import type { Coordinates } from '../../domain/geo';
import type { GeolocationService } from '../../ports';

export class GeolocationError extends Error {
  constructor(
    message: string,
    readonly code: 'denied' | 'unavailable' | 'timeout' | 'unsupported',
  ) {
    super(message);
  }
}

export class BrowserGeolocationService implements GeolocationService {
  constructor(private readonly geo: Geolocation | undefined = globalThis.navigator?.geolocation) {}

  getCurrentPosition(): Promise<Coordinates> {
    return new Promise((resolve, reject) => {
      if (!this.geo) {
        reject(new GeolocationError('Géolocalisation non supportée', 'unsupported'));
        return;
      }
      this.geo.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        (e) => {
          const code = e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? 'timeout' : 'unavailable';
          const msg =
            code === 'denied'
              ? 'Position refusée. Autorise-la dans Réglages > Safari > Position, ou saisis une adresse.'
              : 'Position indisponible. Saisis une adresse.';
          reject(new GeolocationError(msg, code));
        },
        { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
      );
    });
  }
}
