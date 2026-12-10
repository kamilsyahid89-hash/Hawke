/* IPOE geo helpers — offline sun/moon illumination data and MGRS conversion.
 * Sun and moon positions use standard low-precision astronomical formulas
 * (accurate to about a minute for sun times, a few minutes for the moon).
 * MGRS uses the WGS84 ellipsoid with UTM zones, including the Norway/Svalbard exceptions.
 */
(function (root) {
  'use strict';
  const PI = Math.PI, sin = Math.sin, cos = Math.cos, tan = Math.tan, asin = Math.asin, atan = Math.atan2, acos = Math.acos;
  const rad = PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545;

  // ---------------------------------------------------------------------------
  // Sun & moon
  // ---------------------------------------------------------------------------
  const toJulian = (date) => date.valueOf() / dayMs - 0.5 + J1970;
  const fromJulian = (j) => new Date((j + 0.5 - J1970) * dayMs);
  const toDays = (date) => toJulian(date) - J2000;
  const e = rad * 23.4397; // obliquity of the Earth

  const rightAscension = (l, b) => atan(sin(l) * cos(e) - tan(b) * sin(e), cos(l));
  const declination = (l, b) => asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l));
  const altitude = (H, phi, dec) => asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H));
  const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;
  function astroRefraction(h) {
    if (h < 0) h = 0;
    return 0.0002967 / tan(h + 0.00312536 / (h + 0.08901179));
  }

  const solarMeanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);
  function eclipticLongitude(M) {
    const C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M));
    return M + C + rad * 102.9372 + PI;
  }
  function sunCoords(d) {
    const L = eclipticLongitude(solarMeanAnomaly(d));
    return { dec: declination(L, 0), ra: rightAscension(L, 0) };
  }

  const J0 = 0.0009;
  const julianCycle = (d, lw) => Math.round(d - J0 - lw / (2 * PI));
  const approxTransit = (Ht, lw, n) => J0 + (Ht + lw) / (2 * PI) + n;
  const solarTransitJ = (ds, M, L) => J2000 + ds + 0.0053 * sin(M) - 0.0069 * sin(2 * L);
  const hourAngle = (h, phi, d) => acos((sin(h) - sin(phi) * sin(d)) / (cos(phi) * cos(d)));

  const valid = (d) => (d instanceof Date && !isNaN(d) ? d : null);

  /** Sun event times for the calendar day containing `date` (pass local noon). */
  function sunTimes(date, lat, lng) {
    const lw = rad * -lng, phi = rad * lat;
    const d = toDays(date);
    const n = julianCycle(d, lw);
    const ds = approxTransit(0, lw, n);
    const M = solarMeanAnomaly(ds);
    const L = eclipticLongitude(M);
    const dec = declination(L, 0);
    const Jnoon = solarTransitJ(ds, M, L);
    const pair = (angle) => {
      const w = hourAngle(angle * rad, phi, dec);
      const Jset = solarTransitJ(approxTransit(w, lw, n), M, L);
      const Jrise = Jnoon - (Jset - Jnoon);
      return [valid(fromJulian(Jrise)), valid(fromJulian(Jset))];
    };
    const [sunrise, sunset] = pair(-0.833);
    const [bmct, eect] = pair(-6);
    const [bmnt, eent] = pair(-12);
    const [bmat, eeat] = pair(-18);
    return { solarNoon: fromJulian(Jnoon), sunrise, sunset, bmct, eect, bmnt, eent, bmat, eeat };
  }

  function moonCoords(d) {
    const L = rad * (218.316 + 13.176396 * d);
    const M = rad * (134.963 + 13.064993 * d);
    const F = rad * (93.272 + 13.22935 * d);
    const l = L + rad * 6.289 * sin(M);
    const b = rad * 5.128 * sin(F);
    return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * cos(M) };
  }

  function moonAltitude(date, lat, lng) {
    const lw = rad * -lng, phi = rad * lat, d = toDays(date);
    const c = moonCoords(d);
    const H = siderealTime(d, lw) - c.ra;
    const h = altitude(H, phi, c.dec);
    return h + astroRefraction(h);
  }

  function moonIllumination(date) {
    const d = toDays(date), s = sunCoords(d), m = moonCoords(d), sdist = 149598000;
    const phi = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra));
    const inc = atan(sdist * sin(phi), m.dist - sdist * cos(phi));
    const angle = atan(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
    const phase = 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / PI;
    return { fraction: (1 + cos(inc)) / 2, phase, name: phaseName(phase) };
  }

  function phaseName(p) {
    const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
    return names[Math.floor(((p + 1 / 16) % 1) * 8)];
  }

  /** Moonrise/moonset during the local calendar day that starts at `dayStart` (local midnight). */
  function moonTimes(dayStart, lat, lng) {
    const h0 = 0.133 * rad, step = 10 * 60000;
    let rise = null, set = null;
    let t0 = dayStart.valueOf(), a0 = moonAltitude(new Date(t0), lat, lng) - h0;
    const alwaysUp = a0 > 0;
    let crossed = false;
    for (let t = t0 + step; t <= t0 + dayMs; t += step) {
      const a1 = moonAltitude(new Date(t), lat, lng) - h0;
      if ((a0 <= 0) !== (a1 <= 0)) {
        crossed = true;
        const frac = a0 / (a0 - a1);
        const when = new Date(t - step + frac * step);
        if (a0 <= 0 && !rise) rise = when;
        else if (a0 > 0 && !set) set = when;
      }
      a0 = a1;
    }
    return { rise, set, alwaysUp: !crossed && alwaysUp, alwaysDown: !crossed && !alwaysUp };
  }

  /** One day of illumination data for the local calendar date (y, m 1-12, d). */
  function illumination(y, m, d, lat, lng) {
    const noon = new Date(y, m - 1, d, 12, 0, 0);
    const midnight = new Date(y, m - 1, d, 0, 0, 0);
    const sun = sunTimes(noon, lat, lng);
    const moon = moonTimes(midnight, lat, lng);
    const illum = moonIllumination(new Date(y, m - 1, d, 0, 0, 0));
    return { sun, moon, illum };
  }

  // ---------------------------------------------------------------------------
  // UTM / MGRS (WGS84)
  // ---------------------------------------------------------------------------
  const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996;
  const E2 = F * (2 - F), EP2 = E2 / (1 - E2);
  const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
  const COL_SETS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
  const ROW_LETTERS = 'ABCDEFGHJKLMNPQRSTUV';

  function utmZone(lat, lon) {
    let zone = Math.floor((lon + 180) / 6) + 1;
    if (zone > 60) zone = 60;
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
    if (lat >= 72 && lat < 84) {
      if (lon >= 0 && lon < 9) zone = 31;
      else if (lon >= 9 && lon < 21) zone = 33;
      else if (lon >= 21 && lon < 33) zone = 35;
      else if (lon >= 33 && lon < 42) zone = 37;
    }
    return zone;
  }

  const meridianArc = (phi) =>
    A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * phi
      - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * sin(2 * phi)
      + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * sin(4 * phi)
      - (35 * E2 ** 3 / 3072) * sin(6 * phi));

  function toUTM(lat, lon, forceZone) {
    const zone = forceZone || utmZone(lat, lon);
    const lon0 = (zone - 1) * 6 - 180 + 3;
    const phi = lat * rad;
    const N = A / Math.sqrt(1 - E2 * sin(phi) ** 2);
    const T = tan(phi) ** 2;
    const C = EP2 * cos(phi) ** 2;
    const Aa = cos(phi) * (lon - lon0) * rad;
    const M = meridianArc(phi);
    const easting = K0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120) + 500000;
    let northing = K0 * (M + N * tan(phi) * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
    if (lat < 0) northing += 1e7;
    return { zone, easting, northing, north: lat >= 0 };
  }

  function fromUTM(zone, easting, northing, north) {
    const lon0 = (zone - 1) * 6 - 180 + 3;
    const x = easting - 500000;
    const y = north ? northing : northing - 1e7;
    const M = y / K0;
    const mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
    const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * sin(2 * mu)
      + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * sin(4 * mu)
      + (151 * e1 ** 3 / 96) * sin(6 * mu)
      + (1097 * e1 ** 4 / 512) * sin(8 * mu);
    const N1 = A / Math.sqrt(1 - E2 * sin(phi1) ** 2);
    const T1 = tan(phi1) ** 2;
    const C1 = EP2 * cos(phi1) ** 2;
    const R1 = A * (1 - E2) / (1 - E2 * sin(phi1) ** 2) ** 1.5;
    const D = x / (N1 * K0);
    const lat = phi1 - (N1 * tan(phi1) / R1) * (D * D / 2
      - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / cos(phi1);
    return { lat: lat / rad, lon: lon0 + lon / rad };
  }

  function bandLetter(lat) {
    if (lat < -80 || lat > 84) return null;
    return BANDS[Math.min(Math.floor((lat + 80) / 8), 19)];
  }

  /** Lat/lon (decimal degrees) to MGRS, e.g. "18S UJ 23487 06483". precision = digits per axis (1-5). */
  function toMGRS(lat, lon, precision = 5) {
    if (!isFinite(lat) || !isFinite(lon) || lat < -80 || lat > 84) return null;
    const { zone, easting, northing } = toUTM(lat, lon);
    const band = bandLetter(lat);
    const col = COL_SETS[(zone - 1) % 3][Math.floor(easting / 1e5) - 1];
    const row = ROW_LETTERS[(Math.floor(northing / 1e5) + (zone % 2 === 0 ? 5 : 0)) % 20];
    const div = 10 ** (5 - precision);
    const e5 = String(Math.floor((easting % 1e5) / div)).padStart(precision, '0');
    const n5 = String(Math.floor((northing % 1e5) / div)).padStart(precision, '0');
    return `${zone}${band} ${col}${row} ${e5} ${n5}`;
  }

  /** MGRS string to lat/lon of the south-west corner of the grid square. Returns null if invalid. */
  function fromMGRS(str) {
    const s = String(str || '').toUpperCase().replace(/\s+/g, '');
    const m = s.match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
    if (!m) return null;
    const zone = +m[1], band = m[2], col = m[3], row = m[4], digits = m[5];
    if (zone < 1 || zone > 60 || digits.length % 2) return null;
    const prec = digits.length / 2;
    if (prec > 5) return null;
    const mult = 10 ** (5 - prec);
    const e = prec ? +digits.slice(0, prec) * mult : 0;
    const n = prec ? +digits.slice(prec) * mult : 0;

    const colIdx = COL_SETS[(zone - 1) % 3].indexOf(col);
    if (colIdx < 0) return null;
    const easting = (colIdx + 1) * 1e5 + e;

    let rowIdx = ROW_LETTERS.indexOf(row) - (zone % 2 === 0 ? 5 : 0);
    rowIdx = ((rowIdx % 20) + 20) % 20;
    let northing = rowIdx * 1e5 + n;

    const north = band >= 'N';
    const bandIdx = BANDS.indexOf(band);
    const bandSouthLat = bandIdx * 8 - 80;
    const minN = toUTM(bandSouthLat, (zone - 1) * 6 - 180 + 3, zone).northing;
    while (northing < minN - 1) northing += 2e6;

    const half = prec ? mult / 2 : 5e4;
    const corner = fromUTM(zone, easting, northing, north);
    const center = fromUTM(zone, easting + half, northing + half, north);
    return { lat: corner.lat, lon: corner.lon, center, precisionMeters: prec ? mult : 1e5 };
  }

  function formatLatLon(lat, lon, digits = 5) {
    const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W';
    return `${Math.abs(lat).toFixed(digits)}° ${ns}, ${Math.abs(lon).toFixed(digits)}° ${ew}`;
  }

  function toDMS(deg, pos, neg) {
    const h = deg >= 0 ? pos : neg;
    deg = Math.abs(deg);
    let d = Math.floor(deg), mm = Math.floor((deg - d) * 60), ss = ((deg - d) * 60 - mm) * 60;
    if (ss >= 59.95) { ss = 0; mm += 1; }
    if (mm >= 60) { mm = 0; d += 1; }
    return `${d}°${String(mm).padStart(2, '0')}'${ss.toFixed(1).padStart(4, '0')}"${h}`;
  }

  /** Military date-time group, e.g. 091530ZDEC26. */
  function dtg(date = new Date(), zulu = true) {
    const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const p = (n) => String(n).padStart(2, '0');
    if (zulu) {
      return `${p(date.getUTCDate())}${p(date.getUTCHours())}${p(date.getUTCMinutes())}Z${mon[date.getUTCMonth()]}${p(date.getUTCFullYear() % 100)}`;
    }
    return `${p(date.getDate())}${p(date.getHours())}${p(date.getMinutes())}${mon[date.getMonth()]}${p(date.getFullYear() % 100)}`;
  }

  const api = { sunTimes, moonTimes, moonIllumination, illumination, toUTM, fromUTM, toMGRS, fromMGRS, formatLatLon, toDMS, dtg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IPOEGeo = api;
})(typeof self !== 'undefined' ? self : this);
