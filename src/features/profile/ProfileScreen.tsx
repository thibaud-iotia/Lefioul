import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Avatar, Button, Input, PillSelect, Switch } from '../../ui/ds';
import { Dialog, Screen } from '../../ui/layout';
import { withRenderProfiler } from '../../perf/withRenderProfiler';
import { FUEL_LABELS, FUEL_TYPES } from '../../domain/fuel';
import { formatPrice } from '../../domain/format';
import { cheapest } from '../../domain/pricing';
import { getPrice } from '../../domain/station';
import { RADIUS_OPTIONS_KM, type PriceAlert, type ThemePreference } from '../../domain/user';
import { useAuthActions, useCurrentUser } from '../auth/AuthProvider';
import { AlertDialog } from '../alerts/AlertDialog';
import { useAlerts } from '../alerts/useAlerts';
import { AddressSearch } from '../location/AddressSearch';
import { useLocationState } from '../location/LocationProvider';
import { usePreferences, useUpdatePreferences } from '../preferences/usePreferences';
import { useStationViews } from '../stations/useStations';
import './profile.css';

const FUEL_OPTIONS = FUEL_TYPES.map((f) => ({ value: f, label: FUEL_LABELS[f] }));
const RADIUS_OPTIONS = RADIUS_OPTIONS_KM.map((r) => ({ value: String(r), label: `${r} km` }));
const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'Système' },
  { value: 'light', label: 'Clair' },
  { value: 'dark', label: 'Sombre' },
];
const NEARBY_ALERT_RADIUS_KM = 5;

/** 3c — Profil + alertes de prix. */
function ProfileScreen() {
  const user = useCurrentUser();
  const { updateDisplayName, signOut, deleteAccount } = useAuthActions();
  const { prefs } = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const { location } = useLocationState();
  const { alerts, createAlert, updateAlert, removeAlert } = useAlerts();
  const { stations } = useStationViews();

  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState(user.displayName);
  const [nearbyOpen, setNearbyOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);

  const nearbyAlert = alerts.find((a) => a.stationId === null);
  const stationAlerts = alerts.filter((a) => a.stationId !== null);
  const best = cheapest(stations, prefs.fuel);
  const bestPrice = best ? getPrice(best, prefs.fuel)?.value : undefined;

  const toggleNearby = (checked: boolean) => {
    if (nearbyAlert) updateAlert({ id: nearbyAlert.id, patch: { enabled: checked } });
    else if (checked) setNearbyOpen(true);
  };

  return (
    <Screen tabs testId="profile-screen">
      <div className="profile__head">
        <Avatar name={user.displayName} size="lg" />
        <div className="profile__id">
          <div className="profile__name">{user.displayName}</div>
          <div className="profile__email">{user.email}</div>
        </div>
        <button type="button" className="chip profile__edit" onClick={() => setEditOpen(true)}>
          Modifier
        </button>
      </div>

      <div className="screen__body">
        <div className="eyebrow">Préférences</div>
        <Row label="Carburant">
          <PillSelect label="Carburant" tone="brand" value={prefs.fuel} options={FUEL_OPTIONS} onChange={(fuel) => updatePrefs({ fuel })} />
        </Row>
        <Row label="Rayon de recherche">
          <PillSelect
            label="Rayon de recherche"
            value={String(prefs.radiusKm)}
            options={RADIUS_OPTIONS}
            onChange={(r) => updatePrefs({ radiusKm: Number(r) })}
          />
        </Row>
        <Row label="Thème">
          <PillSelect label="Thème" value={prefs.theme} options={THEME_OPTIONS} onChange={(theme) => updatePrefs({ theme })} />
        </Row>
        <Row label="Position">
          <button type="button" className="pill-select profile__location" onClick={() => setLocationOpen(true)}>
            {location?.label ?? 'Définir'} ▾
          </button>
        </Row>

        <div className="eyebrow profile__section">Alertes de prix</div>
        {stationAlerts.map((a) => (
          <AlertRow key={a.id} alert={a} onToggle={(enabled) => updateAlert({ id: a.id, patch: { enabled } })} onRemove={() => removeAlert(a.id)} />
        ))}
        <div className="profile__row profile__row--alert">
          <div className="profile__alert-main">
            <div className="profile__alert-title">Toute station &lt; {NEARBY_ALERT_RADIUS_KM} km</div>
            {nearbyAlert && (
              <div className="profile__alert-sub">
                Sous <b className="mono price--best">{formatPrice(nearbyAlert.threshold, true)}</b> ({FUEL_LABELS[nearbyAlert.fuel]})
              </div>
            )}
          </div>
          <Switch label={`Alerte toute station à moins de ${NEARBY_ALERT_RADIUS_KM} km`} checked={nearbyAlert?.enabled ?? false} onChange={toggleNearby} />
        </div>
        {stationAlerts.length === 0 && <div className="profile__note">Crée une alerte depuis la fiche d'une station (bouton « Alerte prix »).</div>}
        <div className="profile__note">
          Les alertes s'affichent à l'ouverture de l'app. Notifications push iOS : à activer depuis l'app installée.
        </div>
      </div>

      <div className="spacer" />
      <div className="profile__footer">
        <button type="button" className="link-btn link-btn--muted" onClick={() => void signOut()}>
          Se déconnecter
        </button>
        {' · '}
        <button type="button" className="link-btn link-btn--danger" onClick={() => setDeleteOpen(true)}>
          Supprimer mon compte
        </button>
      </div>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} title="Modifier le profil">
        <Input label="Prénom" value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
        <div className="dialog__actions">
          <Button variant="secondary" onClick={() => setEditOpen(false)}>
            Annuler
          </Button>
          <Button
            onClick={async () => {
              await updateDisplayName(name);
              setEditOpen(false);
            }}
          >
            Enregistrer
          </Button>
        </div>
      </Dialog>

      <Dialog open={locationOpen} onClose={() => setLocationOpen(false)} title="Ma position">
        <AddressSearch placeholder="Adresse ou ville…" onPicked={() => setLocationOpen(false)} />
      </Dialog>

      <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Supprimer mon compte ?">
        <p style={{ margin: 0 }}>Tes favoris, alertes et préférences seront définitivement supprimés.</p>
        <div className="dialog__actions">
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            Annuler
          </Button>
          <Button onClick={() => void deleteAccount()}>Supprimer</Button>
        </div>
      </Dialog>

      <AlertDialog
        open={nearbyOpen}
        onClose={() => setNearbyOpen(false)}
        title={`Toute station < ${NEARBY_ALERT_RADIUS_KM} km`}
        fuel={prefs.fuel}
        defaultThreshold={bestPrice !== undefined ? Math.max(0.5, bestPrice - 0.03) : 1.7}
        onConfirm={(threshold) =>
          createAlert({
            stationId: null,
            stationLabel: `Toute station < ${NEARBY_ALERT_RADIUS_KM} km`,
            fuel: prefs.fuel,
            threshold,
            radiusKm: NEARBY_ALERT_RADIUS_KM,
            enabled: true,
          })
        }
      />
    </Screen>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="profile__row">
      <span className="profile__label">{label}</span>
      {children}
    </div>
  );
}

function AlertRow({ alert, onToggle, onRemove }: { alert: PriceAlert; onToggle: (v: boolean) => void; onRemove: () => void }) {
  return (
    <div className="profile__row profile__row--alert" data-testid="alert-row">
      <div className="profile__alert-main">
        <div className="profile__alert-title">{alert.stationLabel}</div>
        <div className="profile__alert-sub">
          Me prévenir sous <b className="mono price--best">{formatPrice(alert.threshold, true)}</b> ({FUEL_LABELS[alert.fuel]})
        </div>
      </div>
      <button type="button" className="icon-btn icon-btn--sm" aria-label={`Supprimer l'alerte ${alert.stationLabel}`} onClick={onRemove}>
        <Trash2 size={16} />
      </button>
      <Switch label={`Alerte ${alert.stationLabel}`} checked={alert.enabled} onChange={onToggle} />
    </div>
  );
}

export default withRenderProfiler(ProfileScreen, 'ProfileScreen');
