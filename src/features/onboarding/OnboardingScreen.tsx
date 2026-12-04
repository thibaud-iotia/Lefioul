import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../ui/ds';
import { Screen } from '../../ui/layout';
import { FuelChips } from '../../ui/station';
import type { FuelType } from '../../domain/fuel';
import { AddressSearch } from '../location/AddressSearch';
import { useLocationActions, useLocationState } from '../location/LocationProvider';
import { usePreferences, useUpdatePreferences } from '../preferences/usePreferences';
import { InstallGuide } from './InstallGuide';
import { isStandalone } from './useStandalone';
import './onboarding.css';

const STEPS = ['Carburant', 'Position', 'Installation'] as const;

/** 3b — Onboarding : carburant, géoloc, installation. */
export default function OnboardingScreen() {
  const navigate = useNavigate();
  const { prefs } = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const { locate } = useLocationActions();
  const { location, locating } = useLocationState();
  const [step, setStep] = useState(0);
  const [fuel, setFuel] = useState<FuelType>(prefs.fuel);
  const [showInstall, setShowInstall] = useState(() => !isStandalone());

  const finish = () => {
    updatePrefs({ fuel, onboarded: true });
    navigate('/', { replace: true });
  };
  const next = () => {
    if (step === 0) updatePrefs({ fuel });
    if (step === 1 && !showInstall) return finish();
    if (step >= STEPS.length - 1) return finish();
    setStep(step + 1);
  };

  return (
    <Screen testId="onboarding-screen">
      <div className="onb__progress">
        {STEPS.map((s, i) => (
          <div key={s} className={`onb__bar${i <= step ? ' onb__bar--done' : ''}`} aria-hidden />
        ))}
        <div className="spacer" />
        <button type="button" className="link-btn link-btn--muted" onClick={finish}>
          Passer
        </button>
      </div>

      <div className="onb__body">
        <div className="eyebrow onb__eyebrow">
          Étape {step + 1} · {STEPS[step]}
        </div>

        {step === 0 && (
          <>
            <h1 className="title-xl">Quel carburant ?</h1>
            <div className="chip-row chip-row--wrap" role="group" aria-label="Carburant">
              <FuelChips value={fuel} onChange={setFuel} size="lg" />
            </div>
            <Button block size="lg" onClick={next}>
              Continuer
            </Button>
          </>
        )}

        {step === 1 && (
          <>
            <h1 className="title-xl">Autoriser la position ?</h1>
            <div className="banner banner--info">Pour trier les stations par distance. Safari te demandera la permission.</div>
            <Button
              block
              size="lg"
              disabled={locating}
              onClick={async () => {
                if (await locate()) next();
              }}
            >
              {locating ? 'Localisation…' : 'Activer la localisation'}
            </Button>
            <div className="onb__or">ou saisir une adresse</div>
            {/* Picking an address moves on, exactly like a successful geolocation. */}
            <AddressSearch placeholder="Adresse ou ville…" onPicked={next} />
            {location && (
              <Button variant="secondary" block onClick={next}>
                Continuer avec « {location.label} »
              </Button>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h1 className="title-xl">Garde-la sous le pouce</h1>
            <p className="onb__text">Ajoute LeFioul à ton écran d'accueil : elle s'ouvrira en plein écran, comme une app.</p>
            <Button block size="lg" onClick={finish}>
              C'est parti
            </Button>
          </>
        )}
      </div>

      <div className="spacer" />
      {showInstall && (
        <div className="onb__install">
          <InstallGuide onClose={step < 2 ? () => setShowInstall(false) : undefined} />
        </div>
      )}
    </Screen>
  );
}
