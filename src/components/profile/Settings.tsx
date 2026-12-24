import React from 'react';
import {Icon} from '@rneui/themed';
import {Column, Container, Key, Label, Value, Wrapper} from './styled';

type Props = {
  onViewRewardSettings: () => void;

  eventModeEnabled?: boolean;
  onViewEventSettings?: () => void;

  /** ENG-701: the offline card refusals. Production builds too. */
  onViewRefusalLog?: () => void;

  /** Dev builds only — see the `__DEV__` row below. */
  onViewCashuCardDebug?: () => void;
  /** Dev builds only — see the `__DEV__` row below. */
  onViewCashuCardSpend?: () => void;
  /** Dev builds only — see the `__DEV__` row below. */
  onViewChargePreview?: () => void;
};

const Settings: React.FC<Props> = ({
  onViewRewardSettings,
  eventModeEnabled,
  onViewEventSettings,
  onViewRefusalLog,
  onViewCashuCardDebug,
  onViewCashuCardSpend,
  onViewChargePreview,
}) => {
  return (
    <Wrapper>
      <Label>Merchant preferences</Label>
      <Container activeOpacity={0.5} onPress={onViewRewardSettings}>
        <Icon name={'diamond-outline'} type="ionicon" />
        <Column>
          <Key>Reward Settings</Key>
          <Value>Configure reward rules</Value>
        </Column>
        <Icon name={'chevron-forward-outline'} type="ionicon" />
      </Container>

      {eventModeEnabled && onViewEventSettings && (
        <Container activeOpacity={0.5} onPress={onViewEventSettings}>
          <Icon name={'calendar-outline'} type="ionicon" />
          <Column>
            <Key>Event Settings</Key>
            <Value>Configure event rewards</Value>
          </Column>
          <Icon name={'chevron-forward-outline'} type="ionicon" />
        </Container>
      )}

      {/* ENG-701: for the operator, so not behind __DEV__ — the route is
          registered in every build (src/routes/index.tsx). */}
      {onViewRefusalLog && (
        <Container activeOpacity={0.5} onPress={onViewRefusalLog}>
          <Icon name={'alert-circle-outline'} type="ionicon" />
          <Column>
            <Key>Card refusals</Key>
            <Value>Charges refused while the mint was offline</Value>
          </Column>
          <Icon name={'chevron-forward-outline'} type="ionicon" />
        </Container>
      )}

      {/* Cashu card bring-up harness. The screen is only registered under
          __DEV__ (src/routes/index.tsx), so this row must be too — otherwise a
          release build offers a row that dead-ends in an unhandled NAVIGATE. */}
      {__DEV__ && onViewCashuCardDebug && (
        <Container activeOpacity={0.5} onPress={onViewCashuCardDebug}>
          <Icon name={'card-outline'} type="ionicon" />
          <Column>
            <Key>eCash card (dev)</Key>
            <Value>Read-only NFC bring-up harness</Value>
          </Column>
          <Icon name={'chevron-forward-outline'} type="ionicon" />
        </Container>
      )}
      {__DEV__ && onViewCashuCardSpend && (
        <Container activeOpacity={0.5} onPress={onViewCashuCardSpend}>
          <Icon name={'card-outline'} type="ionicon" />
          <Column>
            <Key>eCash card spend (dev)</Key>
            <Value>Spend a slot into the settlement queue</Value>
          </Column>
          <Icon name={'chevron-forward-outline'} type="ionicon" />
        </Container>
      )}
      {/* Replays the card-charge choreography with no card (the screen is
          registered only under __DEV__, like the rows above). */}
      {__DEV__ && onViewChargePreview && (
        <Container activeOpacity={0.5} onPress={onViewChargePreview}>
          <Icon name={'play-circle-outline'} type="ionicon" />
          <Column>
            <Key>Preview charge animation</Key>
            <Value>Replays the card charge without a card</Value>
          </Column>
          <Icon name={'chevron-forward-outline'} type="ionicon" />
        </Container>
      )}
    </Wrapper>
  );
};

export default Settings;
