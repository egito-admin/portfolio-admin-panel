/**
 * The countries and time zones of a job's location, which is free text: "Oslo, Norway", "Austin, TX" or "Remote".
 * The browser knows the zones of each country, so only the ones with several need their cities and
 * states named here. A place that could be in more than one zone gets no answer instead of a guess.
 */

export interface Clock {
  place: string;
  zone: string;
}
export interface Clocks {
  clocks: Clock[];
  /** Countries with several time zones, when the text doesn't say where in them. */
  unclear: string[];
}

const EASTERN = 'America/New_York';
const CENTRAL = 'America/Chicago';
const MOUNTAIN = 'America/Denver';
const PACIFIC = 'America/Los_Angeles';
const SAO_PAULO = 'America/Sao_Paulo';

/** Cities that studios are in and that aren't the name of a zone. */
const CITIES: Record<string, string> = {
  ...every(PACIFIC, 'san francisco, san francisco bay area, bay area, san diego, seattle, bellevue, redmond, kirkland, irvine, santa monica, san mateo, san jose, oakland, burbank, sacramento, portland, las vegas, culver city, palo alto, mountain view, sunnyvale, redwood city, foster city, carlsbad'),
  ...every(CENTRAL, 'austin, dallas, houston, plano, frisco, san antonio, madison, minneapolis, new orleans, nashville, st. louis, kansas city'),
  ...every(EASTERN, 'new york city, nyc, boston, atlanta, philadelphia, pittsburgh, raleigh, cary, durham, orlando, miami, tampa, baltimore, rockville, hunt valley, albany, cleveland, columbus, washington dc, brooklyn'),
  ...every(MOUNTAIN, 'salt lake city, colorado springs'),
  ...every('America/Toronto', 'montreal, quebec city, ottawa, waterloo, guelph, mississauga'),
  ...every('America/Edmonton', 'calgary'),
  ...every('America/Vancouver', 'burnaby, kelowna, victoria bc'),
  ...every(SAO_PAULO, 'rio de janeiro, niteroi, curitiba, florianopolis, belo horizonte, porto alegre, brasilia, campinas, joinville, vitoria, goiania'),
  ...every('Australia/Sydney', 'canberra'),
  ...every('Australia/Brisbane', 'gold coast'),
  ...every('Atlantic/Canary', 'las palmas, tenerife, gran canaria'),
  ...every('Asia/Shanghai', 'beijing, shenzhen, guangzhou, chengdu, hangzhou'),
  ...every('Asia/Calcutta', 'bangalore, bengaluru, hyderabad, pune, mumbai, delhi, new delhi, chennai'),
  ...every('Asia/Saigon', 'ho chi minh city, hanoi'),
  ...every('Asia/Tokyo', 'osaka, kyoto, fukuoka'),
  ...every('Europe/London', 'city of london, manchester, edinburgh, guildford, brighton, leamington spa, liverpool, leeds, sheffield, bristol'),
  ...every('Europe/Berlin', 'munich, hamburg, cologne, frankfurt, dusseldorf'),
  ...every('Europe/Paris', 'lyon, montpellier, bordeaux, lille'),
  ...every('Europe/Madrid', 'barcelona, valencia, malaga'),
  ...every('Europe/Stockholm', 'gothenburg, malmo, uppsala, skovde'),
  ...every('Europe/Warsaw', 'krakow, wroclaw, gdansk, katowice'),
  ...every('Europe/Amsterdam', 'rotterdam, utrecht'),
  ...every('Europe/Rome', 'milan, turin'),
  ...every('Europe/Kiev', 'kyiv, lviv'),
};

/** States with one time zone, or where nearly everyone is in the same one. */
const STATES: Record<string, string> = {
  ...every(PACIFIC, 'california, CA, washington, WA, oregon, OR, nevada, NV'),
  ...every(MOUNTAIN, 'colorado, CO, utah, UT, new mexico, NM, montana, MT, wyoming, WY'),
  ...every('America/Phoenix', 'arizona, AZ'),
  ...every(CENTRAL, 'texas, TX, illinois, IL, minnesota, MN, wisconsin, WI, missouri, MO, louisiana, LA, iowa, IA, oklahoma, OK, alabama, AL, arkansas, AR, mississippi, MS, kansas, KS'),
  ...every(EASTERN, 'new york, NY, massachusetts, MA, georgia, GA, florida, FL, north carolina, NC, south carolina, SC, virginia, VA, maryland, MD, pennsylvania, PA, new jersey, NJ, ohio, OH, michigan, MI, connecticut, CT, maine, ME, vermont, VT, new hampshire, NH, rhode island, RI, delaware, DE, indiana, IN, west virginia, WV, district of columbia, DC'),
  ...every('Pacific/Honolulu', 'hawaii, HI'),
  ...every('America/Anchorage', 'alaska, AK'),
  ...every('America/Toronto', 'ontario, ON, quebec, QC'),
  ...every('America/Vancouver', 'british columbia, BC'),
  ...every('America/Edmonton', 'alberta, AB'),
  ...every('America/Winnipeg', 'manitoba, MB'),
  ...every('America/Regina', 'saskatchewan, SK'),
  ...every('America/Halifax', 'nova scotia, NS, new brunswick, NB, prince edward island, PE'),
  ...every('America/St_Johns', 'newfoundland and labrador, NL'),
  ...every('Australia/Sydney', 'new south wales, NSW, australian capital territory, ACT'),
  ...every('Australia/Melbourne', 'victoria, VIC'),
  ...every('Australia/Brisbane', 'queensland, QLD'),
  ...every('Australia/Adelaide', 'south australia'),
  ...every('Australia/Perth', 'western australia'),
  ...every('Australia/Hobart', 'tasmania, TAS'),
  ...every(SAO_PAULO, 'sao paulo, SP, RJ, minas gerais, MG, parana, santa catarina, rio grande do sul, RS, distrito federal'),
};

/** Where nearly everyone of a country with a far island or region is. */
const MAINLAND: Record<string, string> = { ES: 'Europe/Madrid', PT: 'Europe/Lisbon', CN: 'Asia/Shanghai', NZ: 'Pacific/Auckland', CL: 'America/Santiago', EC: 'America/Guayaquil' };
const COUNTRY_NAMES: Record<string, string> = { uk: 'GB', england: 'GB', scotland: 'GB', wales: 'GB', 'northern ireland': 'GB', 'great britain': 'GB', usa: 'US', us: 'US', 'u.s.': 'US', 'u.s.a.': 'US', 'united states of america': 'US', 'the netherlands': 'NL', holland: 'NL', 'czech republic': 'CZ', korea: 'KR', 'republic of korea': 'KR', turkey: 'TR', uae: 'AE', ksa: 'SA', 'hong kong': 'HK', brasil: 'BR', 'viet nam': 'VN', 'russian federation': 'RU' };

function every(zone: string, names: string): Record<string, string> {
  return Object.fromEntries(names.split(', ').map((name) => [name, zone]));
}
const simple = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** What the browser knows about countries and zones, read once, when it's first needed. */
interface World {
  cities: Map<string, string>;
  countries: Map<string, string>;
  zonesOf: Map<string, string[]>;
  /** A zone can be in several. */
  countriesOf: Map<string, string[]>;
}
let world: World | null = null;
function readWorld(): World {
  const names = new Intl.DisplayNames('en', { type: 'region' });
  const [countries, zonesOf, countriesOf] = [new Map<string, string>(), new Map<string, string[]>(), new Map<string, string[]>()];
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  for (const code of letters.flatMap((first) => letters.map((second) => first + second))) {
    const locale = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined };
    const zones = locale.getTimeZones?.() ?? [];
    // A country that's gone, like East Germany, reads as the one that's there now.
    if (!zones.length || names.of(code) === code || locale.region !== code) continue;
    countries.set(simple(names.of(code)!), code);
    zonesOf.set(code, zones);
    for (const zone of zones) countriesOf.set(zone, [...(countriesOf.get(zone) ?? []), code]);
  }
  for (const [name, code] of Object.entries(COUNTRY_NAMES)) countries.set(name, code);
  const cities = new Map(Intl.supportedValuesOf('timeZone').map((zone) => [simple(zone.split('/').at(-1)!.replaceAll('_', ' ')), zone]));
  for (const [name, zone] of Object.entries(CITIES)) cities.set(name, zone);
  // It's a country as well as a state, so only its cities say which. Others are named like a country.
  for (const name of ['georgia', ...countries.keys()]) if (name !== 'singapore' && name !== 'luxembourg' && name !== 'monaco' && name !== 'hong kong') cities.delete(name);
  countries.delete('georgia');
  return { cities, countries, zonesOf, countriesOf };
}

const offsetNow = (zone: string, now: Date) => {
  const part = (timeZone: string) => Date.parse(`${now.toLocaleString('sv-SE', { timeZone })}Z`);
  return Math.round((part(zone) - part('UTC')) / 60_000);
};

/** The clocks of one place, like "Austin, TX, United States", or of a few with commas between them. */
function clocksIn(text: string, { cities, countries, zonesOf, countriesOf }: World, now: Date): { clocks: Clock[]; unclear: [code: string, name: string][]; named: string[] } {
  const parts = text
    .split(/[,()\u2022]|\s[-\u2013\u2014]\s/)
    .map((part) => part.replace(/\b(?:remote|hybrid|on-?site|office|metropolitan area|greater|metro)\b/gi, '').replace(/^[\s:-]+|[\s:-]+$/g, ''))
    .filter(Boolean);
  const isIn = (zone: string, codes: { has(code: string): boolean }) => !!countriesOf.get(zone)?.some((code) => codes.has(code));
  const named = new Map(parts.flatMap((part): [string, string][] => (countries.has(simple(part)) ? [[countries.get(simple(part))!, part]] : [])));
  const states = (isShort: boolean) =>
    parts.flatMap((part): Clock[] => {
      if (/^[A-Z]{2,3}$/.test(part) !== isShort) return [];
      const zone = STATES[isShort ? part : simple(part)];
      if (!zone) return [];
      // DE is Delaware or Germany, and Georgia is a state or a country, so they need the country's name.
      const isTwice = simple(part) === 'georgia' || (isShort && part !== 'CA' && zonesOf.has(part));
      return (named.size ? isIn(zone, named) : !isTwice) ? [{ place: part, zone }] : [];
    });
  const full = states(false);
  // There's a London in Ontario too, so a city has to be in a country or state that the text names.
  const allowed = new Set([...named.keys(), ...full.flatMap(({ zone }) => countriesOf.get(zone) ?? [])]);
  const found = parts.flatMap((part): Clock[] => {
    const zone = cities.get(simple(part));
    return zone && (!allowed.size || isIn(zone, allowed)) ? [{ place: part, zone }] : [];
  });
  // A state says nothing new about a city that's in it.
  const clocks = found.length ? [...found, ...full.filter(({ zone }) => !found.some((one) => isIn(one.zone, new Set(countriesOf.get(zone)))))] : [...full, ...states(true)];

  const unclear: [string, string][] = [];
  for (const [code, name] of named) {
    if (clocks.some(({ zone }) => isIn(zone, new Set([code])))) continue;
    const zones = MAINLAND[code] ? [MAINLAND[code]] : zonesOf.get(code)!;
    if (new Set(zones.map((zone) => offsetNow(zone, now))).size === 1) clocks.push({ place: name, zone: zones[0]! });
    else unclear.push([code, name]);
  }
  return { clocks, unclear, named: [...named.keys()] };
}

// The capital isn't in the state of Washington.
const placesIn = (location: string) => location.replace(/washington,?\s+d\.?c\.?/gi, 'Washington DC').split(/[;|/\n]|\s(?:or|and)\s/);

/** The names of its countries, from its cities when it doesn't say them. None for a place like "Europe" or "Remote". */
export function countriesOf(location: string): string[] {
  const known = (world ??= readWorld());
  const codes = placesIn(location).flatMap((place) => {
    const { clocks, named } = clocksIn(place, known, new Date());
    return named.length ? named : clocks.flatMap(({ zone }) => known.countriesOf.get(zone) ?? []);
  });
  const names = new Intl.DisplayNames('en', { type: 'region' });
  return [...new Set(codes)].map((code) => names.of(code)!);
}

export function clocksOf(location: string, now = new Date()): Clocks {
  const known = (world ??= readWorld());
  const places = placesIn(location);
  const read = places.map((place) => clocksIn(place, known, now));
  // Two places with the same time are one clock.
  const clocks = new Map<number, Clock>();
  for (const clock of read.flatMap((one) => one.clocks)) {
    const offset = offsetNow(clock.zone, now);
    if (!clocks.has(offset)) clocks.set(offset, clock);
  }
  const answered = new Set(read.flatMap((one) => one.clocks).flatMap(({ zone }) => known.countriesOf.get(zone) ?? []));
  const unclear = new Map(read.flatMap((one) => one.unclear).filter(([code]) => !answered.has(code)));
  return { clocks: [...clocks.values()], unclear: [...unclear.values()] };
}

/** "Oslo: 6:05 PM, GMT+1, 4 hours ahead of you". `here` is the reader's own zone. */
export function clockText({ place, zone }: Clock, now = new Date(), here = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const time = now.toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
  const day = now.toLocaleDateString('en-US', { timeZone: zone, weekday: 'long' });
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(now).find(({ type }) => type === 'timeZoneName')!.value;
  const hours = (offsetNow(zone, now) - offsetNow(here, now)) / 60;
  const apart = hours === 0 ? 'the same time as you' : `${Math.abs(hours)} ${Math.abs(hours) === 1 ? 'hour' : 'hours'} ${hours > 0 ? 'ahead of' : 'behind'} you`;
  return `${place}: ${time}${day === now.toLocaleDateString('en-US', { timeZone: here, weekday: 'long' }) ? '' : ` on ${day}`}, ${name}, ${apart}`;
}

/** Everything there is to say about the time at a location, one line for each place. */
export function timesAt(location: string, now = new Date()): string[] {
  const { clocks, unclear } = clocksOf(location, now);
  return [...clocks.map((clock) => clockText(clock, now)), ...unclear.map((name) => `${name} has several time zones`)];
}
