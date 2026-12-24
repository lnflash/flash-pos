import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AppState,
  NativeEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';

type Event = {
  sessionId: string;
  type: 'started' | 'interim' | 'final' | 'error' | 'end';
  text?: string;
};
type Phase = 'idle' | 'preparing' | 'listening' | 'finishing';
type Bridge = {
  capability(locale: string): Promise<boolean>;
  requestPermission(): Promise<string>;
  start(id: string, locale: string, hints: string[]): void;
  stop(id: string): void;
  abort(id: string): void;
  addListener(name: string): void;
  removeListeners(count: number): void;
};

const unavailable =
  'On-device dictation is unavailable for this language. You can still type your note.';
const permission =
  'To dictate a note, allow microphone and speech access in Settings. You can also type it.';
const noSpeech = 'No words were heard. Try again or type your note.';
const bridge = (): Bridge | undefined => NativeModules.NoteDictation;

// Some English locales, including en-JM, may only have an en-US model installed.
async function supportedLocale(native: Bridge): Promise<string | undefined> {
  const preferred = Intl.DateTimeFormat()
    .resolvedOptions()
    .locale.replace(/_/g, '-');
  if (await native.capability(preferred)) {
    return preferred;
  }
  if (
    /^en\b/i.test(preferred) &&
    preferred.toLowerCase() !== 'en-us' &&
    (await native.capability('en-US'))
  ) {
    return 'en-US';
  }
}

let nextSession = 0;

export function useNoteDictation(append: (transcript: string) => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [partial, setPartial] = useState('');
  const [message, setMessage] = useState('');
  const session = useRef<string | null>(null);

  const cancel = useCallback(() => {
    const id = session.current;
    session.current = null;
    if (id) {
      bridge()?.abort(id);
    }
    setPartial('');
    setPhase('idle');
    setMessage('');
  }, []);

  useEffect(() => {
    const native = bridge();
    if (!native) {
      return;
    }
    const events = new NativeEventEmitter(native).addListener(
      'NoteDictationEvent',
      (event: Event) => {
        if (event.sessionId !== session.current) {
          return;
        }
        if (event.type === 'started') {
          setPhase(current =>
            current === 'finishing' ? current : 'listening',
          );
        } else if (event.type === 'interim') {
          setPartial(event.text || '');
        } else if (event.type === 'final') {
          const text = event.text?.trim();
          if (text) {
            append(text);
          } else {
            setMessage(noSpeech);
          }
          session.current = null;
          setPartial('');
          setPhase('idle');
        } else if (event.type === 'error' || event.type === 'end') {
          session.current = null;
          setPartial('');
          setPhase('idle');
          const errors: Record<string, string> = {
            permission,
            unavailable,
            'no-speech': noSpeech,
            interrupted: 'Dictation stopped. Try again when you’re ready.',
          };
          setMessage(
            errors[event.text || ''] ||
              'Couldn’t finish dictation. Try again or type your note.',
          );
        }
      },
    );
    const background = AppState.addEventListener('change', state => {
      if (state === 'background' && session.current) {
        cancel();
      }
    });
    return () => {
      events.remove();
      background.remove();
      const id = session.current;
      session.current = null;
      if (id) {
        native.abort(id);
      }
    };
  }, [append, cancel]);

  async function start() {
    if (session.current) {
      return;
    }
    const native = bridge();
    if (!native) {
      setMessage(unavailable);
      return;
    }
    const id = String(++nextSession);
    session.current = id;
    setPhase('preparing');
    setPartial('');
    setMessage('');
    try {
      const locale = await supportedLocale(native);
      if (session.current !== id) {
        return;
      }
      if (!locale) {
        cancel();
        setMessage(unavailable);
        return;
      }
      const granted =
        Platform.OS === 'android'
          ? await PermissionsAndroid.request(
              PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
            )
          : await native.requestPermission();
      if (session.current !== id) {
        return;
      }
      if (granted !== 'granted') {
        cancel();
        setMessage(permission);
        return;
      }
      native.start(id, locale, []);
    } catch {
      if (session.current === id) {
        cancel();
        setMessage(unavailable);
      }
    }
  }

  function stop() {
    if (session.current && phase === 'listening') {
      setPhase('finishing');
      bridge()?.stop(session.current);
    }
  }

  return {phase, partial, message, start, stop, cancel};
}
