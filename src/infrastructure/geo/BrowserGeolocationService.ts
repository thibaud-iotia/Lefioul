import type { Coordinates } from '../../domain/geo';
import type { GeolocationService } from '../../ports';

export type GeolocationErrorCode = 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure';

export class GeolocationError extends Error {
  constructor(
    message: string,
    readonly code: GeolocationErrorCode,
  ) {
    super(message);
  }
}

// W3C GeolocationPositionError codes. Compared as numbers: some engines don't expose the
// PERMISSION_DENIED/TIMEOUT constants on the error instance, which made every failure look like "unavailable".
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

interface Attempt {
  readonly enableHighAccuracy: boolean;
  readonly timeout: number;
  readonly maximumAge: number;
}

/**
 * 1. Fast, low-accuracy fix (Wi-Fi / cell, or a recent cached position).
 * 2. If the phone has no network location (Wi-Fi off, indoors, Android "accuracy" off…), retry with GPS.
 */
const ATTEMPTS: readonly Attempt[] = [
  { enableHighAccuracy: false, timeout: 8_000, maximumAge: 5 * 60_000 },
  { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
];

/** Extra time on top of `timeout` before giving up when the browser never calls back (permission prompt ignored…). */
const WATCHDOG_GRACE_MS = 15_000;

export interface BrowserGeolocationOptions {
  readonly geolocation?: Geolocation;
  readonly isSecureContext?: boolean;
  readonly isIos?: boolean;
  readonly attempts?: readonly Attempt[];
  readonly watchdogGraceMs?: number;
}

const detectIos = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export class BrowserGeolocationService implements GeolocationService {
  private readonly geo: Geolocation | undefined;
  private readonly secure: boolean;
  private readonly ios: boolean;
  private readonly attempts: readonly Attempt[];
  private readonly grace: number;

  constructor(options: BrowserGeolocationOptions = {}) {
    this.geo = 'geolocation' in options ? options.geolocation : globalThis.navigator?.geolocation;
    this.secure = options.isSecureContext ?? globalThis.isSecureContext ?? true;
    this.ios = options.isIos ?? detectIos();
    this.attempts = options.attempts ?? ATTEMPTS;
    this.grace = options.watchdogGraceMs ?? WATCHDOG_GRACE_MS;
  }

  async getCurrentPosition(): Promise<Coordinates> {
    // Browsers only expose the position to HTTPS pages (e.g. an app opened via http://192.168.x.x fails silently).
    if (!this.secure) {
      throw new GeolocationError('La localisation exige une connexion sécurisée (https). Saisis une adresse.', 'insecure');
    }
    if (!this.geo) throw new GeolocationError('Géolocalisation non supportée. Saisis une adresse.', 'unsupported');

    let last: GeolocationError | undefined;
    for (const attempt of this.attempts) {
      try {
        return await this.request(this.geo, attempt);
      } catch (e) {
        last = e as GeolocationError;
        if (last.code === 'denied') break; // retrying won't help, and must not re-prompt
      }
    }
    throw last ?? new GeolocationError(this.message('unavailable'), 'unavailable');
  }

  private request(geo: Geolocation, attempt: Attempt): Promise<Coordinates> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const watchdog = setTimeout(() => fail('timeout'), attempt.timeout + this.grace);
      const fail = (code: GeolocationErrorCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(watchdog);
        reject(new GeolocationError(this.message(code), code));
      };
      try {
        geo.getCurrentPosition(
          (p) => {
            if (settled) return;
            settled = true;
            clearTimeout(watchdog);
            resolve({ lat: p.coords.latitude, lon: p.coords.longitude });
          },
          (e) => fail(e.code === PERMISSION_DENIED ? 'denied' : e.code === TIMEOUT ? 'timeout' : 'unavailable'),
          attempt,
        );
      } catch {
        fail('unavailable');
      }
    });
  }

  private message(code: GeolocationErrorCode): string {
    if (code === 'denied') {
      return this.ios
        ? 'Position refusée. Sur iPhone : Réglages > Confidentialité et sécurité > Service de localisation > Sites web Safari > « Lorsque l’app est active », puis réessaie. Ou saisis une adresse.'
        : 'Position refusée. Autorise la position pour ce site dans le navigateur et active la localisation du téléphone, puis réessaie. Ou saisis une adresse.';
    }
    if (code === 'timeout') return 'La position met trop de temps à arriver. Réessaie ou saisis une adresse.';
    return 'Position indisponible. Active la localisation du téléphone ou saisis une adresse.';
  }
}
