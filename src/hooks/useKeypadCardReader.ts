import {useCallback, useEffect, useRef, useState} from 'react';
import {Platform} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import NfcManager, {NfcTech} from 'react-native-nfc-manager';

// hooks
import {useFlashcard} from './useFlashcard';

// services
import {
  CARD_NEEDS_UPDATE,
  CardError,
  getCard,
  isCardNeedsUpdate,
  readCard,
  type CardSummary,
  type Transceiver,
} from '../services/cashuCard';
import {reconcileOwedChange, writeOwedChange} from '../services/cashuCharge';
import {
  outstandingChangeForCard,
  type OwedChangeEntry,
} from '../services/cashuSettlement';
import {toWaitingTopUp, waitingTopUpsForCard} from '../services/cashuTopUp';
import {
  cancelCardSession,
  describeCardFailure,
  isCardReadingSupported,
  isMultiRequestError,
  isUserCancel,
  openCardSession,
  usingCardBridge,
} from '../services/cashuCardNfc';

// utils
import {hasLnurlwRecord, isIsoDepTag} from '../utils/nfcTag';
import {toastShow} from '../utils/toast';

// RootStackParamList is ambient (src/types/routes.d.ts).
type KeypadNav = StackNavigationProp<RootStackType, 'Keypad'>;

/** What the keypad session claims: a v2 javacard, or a v1 BoltCard's NDEF. */
export const KEYPAD_CARD_TECHS: NfcTech[] = [NfcTech.IsoDep, NfcTech.Ndef];

/** The CoreNFC sheet's prompt for the iOS one-shot read. */
export const IOS_BALANCE_SHEET_MESSAGE = 'Hold the card to check its balance';

/**
 * Breather before re-arming after a failed session. A request that rejects
 * at once (a bridge fault, a tag the stack refuses) would otherwise spin:
 * toast, re-arm, reject, toast, ... as fast as the bridge answers.
 */
export const REARM_AFTER_ERROR_MS = 750;

/**
 * An ISO-DEP tag that does not host the Flash applet (SW 0x6A82 on SELECT):
 * a bank card, a transit card, an old BoltCard without NDEF. Not a failure of
 * anything — say so quietly instead of raising an error.
 */
function isNotAFlashCard(error: unknown): boolean {
  if (error instanceof CardError && error.sw === 0x6a82) {
    return true;
  }
  return /applet not found/i.test(error instanceof Error ? error.message : '');
}

type SessionOutcome = 'routed' | 'cancelled' | 'failed' | 'busy';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

const sumSat = (entries: OwedChangeEntry[]) =>
  entries.reduce((t, e) => t + e.amount, 0);

type BalanceParams = RootStackType['CashuCardBalance'];

/**
 * Change from an earlier charge that this card is still owed (ENG-630: a
 * LOAD refused mid-write, a tag lost, a killed app). A card that may take it
 * in this very session does — a card with no PIN, or one whose GET_INFO
 * says the change may go on with no PIN (the change grant: the tap after a
 * payment), since the keypad has no pad — and the balance is re-read so the
 * screen shows the card as it now is. Any other PIN card is told what is
 * waiting — after the same read-only reconcile against the card's change
 * openings, so a piece already on the card is not counted — and the next
 * charge writes it (`executeCharge`, after the PIN verify). A LOAD the card
 * would refuse for want of the PIN (6982) is never sent.
 *
 * A balance tap is a READ. The write is opportunistic, and nothing it does
 * may veto the read: the owed-change store failing, a slot read failing, or
 * the card refusing a LOAD (6A84 — full, with change owed, is exactly the
 * field case) all leave the summary true and the change recorded, and the
 * screen opens with what is still waiting. The next charge's `readAndPlan`
 * fails closed on its own.
 *
 * `transceive` is the session's own channel (NFC, or the dev card bridge).
 */
async function settleOwedChange(
  summary: CardSummary,
  transceive: Transceiver,
): Promise<BalanceParams> {
  let owed: OwedChangeEntry[] = [];
  try {
    owed = await outstandingChangeForCard(summary.pubkey);
  } catch {
    owed = [];
  }
  if (owed.length === 0) {
    return {summary};
  }
  const now = Date.now();
  const mayLoad = summary.info.pinState === 'unset' || summary.info.changeGrant;
  if (!mayLoad) {
    // The write waits for the next charge (after the PIN verify), but the
    // read-only reconcile does not: GET_CHANGE is never PIN-gated, and a
    // piece whose LOAD landed with its answer lost is on the card AND
    // 'owed' on disk at once. Told `sumSat(owed)` straight from the store,
    // the screen would show a balance that already holds that piece plus
    // "Change waiting — added on the next charge", and the next charge
    // would reconcile it away and add nothing. So count only what the card
    // does not hold. A failed reconcile still may not veto the read: it
    // falls back to what the store says.
    let remaining = owed;
    try {
      const record = await getCard(transceive);
      remaining = await reconcileOwedChange({
        transceive,
        cardPubkey: summary.pubkey,
        refundKey: record.refundKey,
        now,
      });
    } catch {
      remaining = owed;
    }
    return remaining.length === 0
      ? {summary}
      : {summary, owedChangeSat: sumSat(remaining)};
  }
  let remaining = owed;
  let written: OwedChangeEntry[] = [];
  try {
    const record = await getCard(transceive);
    remaining = await reconcileOwedChange({
      transceive,
      cardPubkey: summary.pubkey,
      refundKey: record.refundKey,
      now,
    });
    if (remaining.length === 0) {
      // Every piece was already on the card (a lost LOAD answer): nothing
      // was added now, so nothing is said about it.
      return {summary};
    }
    written = await writeOwedChange({
      transceive,
      owed: remaining,
      now,
    });
  } catch {
    // A piece may have landed before the refusal: show the balance as it is
    // now when the card will still answer, the pre-write one when it won't.
    const latest = await readCard(transceive).catch(() => summary);
    return {
      summary: latest,
      owedChangeSat: await stillOwedSat(summary, remaining, new Set()),
    };
  }
  // Only what this tap put on the card — never the pieces reconcile found
  // already there, and never a piece the write resolved without sending
  // (the store refusing the write-ahead mark ends the write short, quietly).
  // Whatever it did not send is still waiting, and the screen says so.
  const params: BalanceParams = {summary: await readCard(transceive)};
  if (written.length > 0) {
    params.changeAddedSat = sumSat(written);
  }
  if (written.length < remaining.length) {
    const sent = new Set(written.map(e => e.id));
    params.owedChangeSat = await stillOwedSat(
      summary,
      remaining.filter(e => !sent.has(e.id)),
      sent,
    );
  }
  return params;
}

/**
 * What the card is still owed after a write that did not finish.
 * `writeOwedChange` marks each piece as the card answers, so the store is
 * the truth when it reads; `fallback` (what the write was sent) when it
 * does not. A piece in `sent` is on the card whatever the store says: the
 * write reports it even when the store refused its `written` mark, and
 * counting it as waiting as well would promise it twice on the screen.
 */
async function stillOwedSat(
  summary: CardSummary,
  fallback: OwedChangeEntry[],
  sent: ReadonlySet<string>,
): Promise<number> {
  try {
    const owed = await outstandingChangeForCard(summary.pubkey);
    return sumSat(owed.filter(e => !sent.has(e.id)));
  } catch {
    return sumSat(fallback);
  }
}

/**
 * What the balance screen needs to offer a top-up (ENG-853): the card's mint
 * and unit (GET_CARD) and the top-ups this phone holds for it. The owed
 * change whose slots a top-up may not take is read where it is used (the
 * balance screen, the quote, the load), never carried stale in the params.
 * Fail-soft, every part: a balance
 * tap is a READ, and nothing here may veto it. A card whose record will not
 * read opens with no mint, and the screen offers no top-up.
 */
async function topUpParams(
  summary: CardSummary,
  transceive: Transceiver,
): Promise<Partial<BalanceParams>> {
  const params: Partial<BalanceParams> = {};
  try {
    const record = await getCard(transceive);
    if (typeof record?.mint === 'string' && record.mint) {
      params.cardMint = record.mint;
      params.cardUnit = record.unit;
    }
  } catch {
    // No mint, no top-up: the read stands.
  }
  try {
    const waiting = await waitingTopUpsForCard(summary.pubkey);
    if (waiting.length > 0) {
      params.waitingTopUps = waiting.map(toWaitingTopUp);
    }
  } catch {
    // Never throws by contract; a guard all the same.
  }
  return params;
}

/**
 * The keypad's card reader: tap a Flashcard on the POS home screen and see
 * its balance, whichever generation it is.
 *
 * One multi-tech session ([IsoDep, Ndef]) and a route by what tapped:
 *   - an NDEF record starting `lnurlw` (Flashcard v1 / BoltCard) is handed to
 *     the Flashcard context's `handleTag`, the existing path — it fetches the
 *     BTCPay balance page and opens FlashcardBalance;
 *   - an IsoDep card with no such record (Flashcard v2 / Cashu javacard) is
 *     read IN THIS SESSION (SELECT → GET_INFO → GET_PUBKEY → AUTH →
 *     GET_BALANCE, nothing written; a card that cannot prove its key fails
 *     the read) and CashuCardBalance opens with the summary; a 0.x card is
 *     told it needs an update;
 *   - anything else goes to `handleTag` too, which already owns the UX for
 *     odd tags ("NDEF message not found.").
 *
 * Android: armed silently for as long as the keypad is focused. There is no
 * sheet, so a pending request is invisible; it also suppresses the context's
 * DiscoverTag listener app-wide and a second request rejects with
 * ERR_MULTI_REQ (see the header of services/cashuCardNfc.ts). Hence: one
 * session at a time (`armedRef`), cancelled on blur and unmount, always, and
 * re-armed only while the screen is still the focused one.
 *
 * iOS: never armed passively — a pending request puts the system scanning
 * sheet over the app. `readOnce` runs the same session once, on demand, under
 * the sheet, and does not re-arm.
 */
export function useKeypadCardReader(enabled = true, passive = true) {
  const navigation = useNavigation<KeypadNav>();
  const {handleTag, setNfcBusy} = useFlashcard();
  const [reading, setReading] = useState(false);

  // A request is pending or a read is in flight. The ref, not the state, is
  // what the guard reads — correct even for two calls in one render tick.
  const armedRef = useRef(false);
  // Bumped on every focus and blur; a loop whose generation is stale stops.
  const focusGenRef = useRef(0);
  // The Android arm loop in flight, awaited before a new one starts so two
  // loops never overlap across a quick blur → focus.
  const loopRef = useRef<Promise<void>>(Promise.resolve());
  const handleTagRef = useRef(handleTag);

  useEffect(() => {
    handleTagRef.current = handleTag;
  }, [handleTag]);

  const runSession = useCallback(
    async (alertMessage?: string): Promise<SessionOutcome> => {
      if (armedRef.current) {
        return 'busy';
      }
      // The focus generation this session belongs to. A blur mid-session
      // (Android: `cancelCardSession` kills the IsoDep channel under an
      // in-flight LOAD/GET_PROOF, which then rejects with a transceive
      // error, not UserCancel) bumps it; a session whose generation is
      // stale must neither open the balance sheet over the screen the
      // operator moved to nor toast at them there.
      const gen = focusGenRef.current;
      armedRef.current = true;
      setNfcBusy(true);
      setReading(true);
      try {
        // Synchronous up to the first await: a blur that lands after this
        // line finds a request to cancel, never a gap (openCardSession
        // issues the request before its own first await).
        const session = await openCardSession({
          techs: KEYPAD_CARD_TECHS,
          alertMessage,
        });
        const tag = await session.getTag();
        if (!tag) {
          return 'failed';
        }
        if (hasLnurlwRecord(tag) || !isIsoDepTag(tag)) {
          handleTagRef.current(tag);
          return 'routed';
        }
        const summary = await readCard(session.transceive);
        const params = await settleOwedChange(summary, session.transceive);
        Object.assign(
          params,
          await topUpParams(params.summary, session.transceive),
        );
        // Close the session before the balance screen takes the foreground.
        await session.close();
        if (gen !== focusGenRef.current) {
          return 'cancelled';
        }
        navigation.navigate('CashuCardBalance', params);
        return 'routed';
      } catch (error) {
        // Our own blur/unmount cancel, or the iOS sheet's Cancel button:
        // the operator's doing, not a failure. The blur's cancel may also
        // surface as a transceive error from the APDU it cut off — a stale
        // generation says which it was.
        if (isUserCancel(error) || gen !== focusGenRef.current) {
          return 'cancelled';
        }
        // Another screen's request is still pending (ERR_MULTI_REQ): not a
        // card failure, nothing to tell the merchant. Re-arm after the
        // breather; the finally below clears the stray request.
        if (isMultiRequestError(error)) {
          return 'busy';
        }
        // A 0.x card: refused before anything is written or spent, and said
        // so plainly (decision 8) — never as "Not a Flash card".
        if (isCardNeedsUpdate(error)) {
          toastShow({message: CARD_NEEDS_UPDATE, type: 'info'});
          return 'failed';
        }
        if (isNotAFlashCard(error)) {
          toastShow({message: 'Not a Flash card', type: 'info'});
          return 'failed';
        }
        toastShow({message: describeCardFailure(error), type: 'error'});
        return 'failed';
      } finally {
        await cancelCardSession();
        armedRef.current = false;
        setNfcBusy(false);
        setReading(false);
      }
    },
    [navigation, setNfcBusy],
  );

  // Android only: keep one request armed while focused, re-arming after
  // every session until the screen blurs.
  const armLoop = useCallback(
    async (gen: number) => {
      if (!(await isCardReadingSupported())) {
        return;
      }
      while (gen === focusGenRef.current) {
        const outcome = await runSession();
        if (
          (outcome === 'failed' || outcome === 'busy') &&
          gen === focusGenRef.current
        ) {
          await sleep(REARM_AFTER_ERROR_MS);
        }
      }
    },
    [runSession],
  );

  useFocusEffect(
    useCallback(() => {
      if (!enabled) {return;}
      const gen = ++focusGenRef.current;
      if (passive && Platform.OS === 'android') {
        // ENG-704: flush any request still pending before the first arm.
        // Card screens release their own request from `beforeRemove`
        // (useCardSessionRelease), before this focus lands; this is the
        // backstop for one that did not (a screen removed without the
        // event, a session opened in the gap), whose request would make our
        // arm hit ERR_MULTI_REQ. The previous loop has ended by now (the
        // blur cancelled our own request), so this never cancels the
        // keypad's own request; with nothing pending it is a no-op.
        loopRef.current = loopRef.current
          .then(() =>
            gen === focusGenRef.current ? cancelCardSession() : undefined,
          )
          .then(() => (gen === focusGenRef.current ? armLoop(gen) : undefined));
      }
      return () => {
        focusGenRef.current++;
        if (armedRef.current) {
          // Rejects the pending request with UserCancel; runSession's
          // finally then clears the busy flag and the loop sees a stale gen.
          cancelCardSession();
        }
        setNfcBusy(false);
      };
    }, [enabled, passive, armLoop, setNfcBusy]),
  );

  /** iOS: one session under the system sheet. Safe to press twice. */
  const readOnce = useCallback(async () => {
    // The dev card bridge needs no radio, and on the simulator start()
    // rejects (an unhandled rejection whose LogBox toast covers the keypad).
    if (!usingCardBridge()) {
      NfcManager.start();
    }
    await runSession(IOS_BALANCE_SHEET_MESSAGE);
  }, [runSession]);

  return {readOnce, reading};
}
