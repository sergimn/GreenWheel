import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bookedPoints,
  cleanLabel,
  confirmSummary,
  driverAddress,
  LABEL_MAX,
  labelFor,
  pointKey,
  rememberLabel,
  suggestFor,
  suggestLabel,
  tripKey,
} from '../public/lib/confirm.js';
import { t } from '../public/lib/i18n.js';

// Public places, in the shape Nominatim names them.
const SANTS =
  'Estació de Sants, Plaça dels Països Catalans, la Bordeta, Sants-Montjuïc, Barcelona, Barcelonès, Barcelona, Catalunya, 08014, Espanya';
const GLORIES_34 =
  '34, Plaça de les Glòries Catalanes, el Parc i la Llacuna del Poblenou, Sant Martí, Barcelona, Barcelonès, Barcelona, Catalunya, 08018, Espanya';

const origin = { x: '2.1404', y: '41.379', address: SANTS };
const destination = { x: '2.187', y: '41.4036', address: GLORIES_34 };

test('suggestLabel: the place name, or the street and number', () => {
  assert.equal(suggestLabel(SANTS), 'Estació de Sants');
  assert.equal(suggestLabel(GLORIES_34), 'Plaça de les Glòries Catalanes, 34');
  assert.equal(suggestLabel('12-14, Carrer de Sants, Sants, Barcelona'), 'Carrer de Sants, 12-14');
  assert.equal(suggestLabel('Carrer de Sants, Sants, Barcelona, 08014, Espanya'), 'Carrer de Sants');
});

test('suggestLabel: house numbers in every shape OpenStreetMap has keep their street', () => {
  for (const number of ['5B', '5 B', '5 bis', '5bis', '7 ter', '12;14', '12/14', '12 - 14', 's/n', 'S/N']) {
    assert.equal(suggestLabel(`${number}, Carrer de Sants, Sants, Barcelona`), `Carrer de Sants, ${number}`, number);
  }
  // Several numbers split by commas.
  assert.equal(suggestLabel('12, 14, Carrer de Sants, Sants, Barcelona'), 'Carrer de Sants, 12, 14');
  assert.equal(suggestLabel('Carrer de Sants, 79 bis, Barcelona'), 'Carrer de Sants, 79 bis');
  assert.equal(suggestLabel('Carrer de Sants, s/n, Barcelona'), 'Carrer de Sants, s/n');
  // A name that starts with a number is a name, not a house number.
  assert.equal(suggestLabel('22@ Barcelona, Carrer de Pere IV, Barcelona'), '22@ Barcelona');
  assert.equal(suggestLabel('79'), '79');
});

test('suggestLabel: an address written street first keeps its number', () => {
  // The shape the official app sends: street, number, city, country.
  assert.equal(suggestLabel('Carrer de Sants, 79, Barcelona, Espanya'), 'Carrer de Sants, 79');
});

test('suggestLabel: short names, coordinates and nothing stay as they are', () => {
  assert.equal(suggestLabel('Estació de Sants'), 'Estació de Sants');
  // What a point is called when no street address was found for it.
  assert.equal(suggestLabel('41.37900, 2.14040'), '41.37900, 2.14040');
  assert.equal(suggestLabel(''), '');
  assert.equal(suggestLabel(null), '');
  assert.equal(suggestLabel('  , Barcelona'), 'Barcelona');
});

test('cleanLabel: one line, trimmed, at most LABEL_MAX characters', () => {
  assert.equal(cleanLabel('  Estació de Sants,\n  entrada principal  '), 'Estació de Sants, entrada principal');
  assert.equal(cleanLabel('x'.repeat(LABEL_MAX + 20)).length, LABEL_MAX);
  assert.equal(cleanLabel(undefined), '');
});

test('labelFor: the label typed for the same point, else the suggestion', () => {
  const saved = { key: pointKey(origin), text: 'Estació de Sants, entrada principal' };
  assert.equal(labelFor(origin, saved), 'Estació de Sants, entrada principal');
  assert.equal(labelFor(origin, null), 'Estació de Sants');
  // A point that moved, even with the same name, gets the suggestion again.
  assert.equal(labelFor({ ...origin, x: '2.1405' }, saved), 'Estació de Sants');
});

test('rememberLabel: keeps a typed label, not the suggestion', () => {
  assert.deepEqual(rememberLabel(origin, '  Estació de Sants, entrada principal '), {
    key: '2.1404,41.379',
    text: 'Estació de Sants, entrada principal',
  });
  assert.equal(rememberLabel(origin, 'Estació de Sants'), null);
});

test('rememberLabel: an emptied field is kept, so the full address is sent again', () => {
  const saved = rememberLabel(origin, '   ');
  assert.deepEqual(saved, { key: '2.1404,41.379', text: '' });
  assert.equal(labelFor(origin, saved), '');
  const booked = bookedPoints({
    origin,
    destination,
    originLabel: labelFor(origin, saved),
    destinationLabel: 'x',
    noDestination: false,
  });
  assert.equal(booked.origin.address, SANTS);
});

test('tripKey: changes when either point moves', () => {
  const key = tripKey(origin, destination);
  assert.equal(key, tripKey({ ...origin }, { ...destination }));
  assert.notEqual(key, tripKey(origin, { ...destination, y: '41.4037' }));
  assert.notEqual(key, tripKey(destination, origin));
});

test('bookedPoints: same coordinates, the labels as addresses', () => {
  const booked = bookedPoints({
    origin,
    destination,
    originLabel: ' Estació de Sants, entrada principal ',
    destinationLabel: 'Glòries',
    noDestination: false,
  });
  assert.deepEqual(booked, {
    origin: { x: '2.1404', y: '41.379', address: 'Estació de Sants, entrada principal' },
    destination: { x: '2.187', y: '41.4036', address: 'Glòries' },
  });
});

test('bookedPoints: a blank label sends the full address', () => {
  const booked = bookedPoints({ origin, destination, originLabel: '  ', destinationLabel: '', noDestination: false });
  assert.equal(booked.origin.address, SANTS);
  assert.equal(booked.destination?.address, GLORIES_34);
});

test('bookedPoints: no destination when the passenger will tell the driver', () => {
  const booked = bookedPoints({
    origin,
    destination,
    originLabel: 'Sants',
    destinationLabel: 'Glòries',
    noDestination: true,
  });
  assert.equal(booked.destination, null);
  assert.equal(booked.origin.address, 'Sants');
});

test('bookedPoints: a trip with no destination books none, whatever the box says', () => {
  const booked = bookedPoints({
    origin,
    destination: null,
    originLabel: 'Sants',
    destinationLabel: '',
    noDestination: false,
  });
  assert.equal(booked.destination, null);
  assert.equal(booked.origin.address, 'Sants');
});

const service = {
  id: 1,
  key: null,
  title: { ca: 'Taxi Eco', es: 'Taxi Eco' },
  people: 4,
  luggage: 2,
  closedPrice: false,
  price: undefined,
  /** @type {[number, number]} */
  priceRange: [11.65, 14.55],
};

test('confirmSummary: the service, its price and a line of facts', () => {
  const route = { wkt: 'LINESTRING(2.14 41.38, 2.19 41.40)', distance: '3.951', time: 720 };
  assert.deepEqual(confirmSummary({ service, route, noDestination: false, locale: 'ca', t }), {
    name: 'Taxi Eco',
    price: '11.65 – 14.55 €',
    facts: '4 persones · 2 maletes · 3,95 km · En efectiu al taxista',
  });
});

test('confirmSummary: with no destination the meter sets the price, and there is no distance', () => {
  const route = { wkt: 'LINESTRING(2.14 41.38, 2.19 41.40)', distance: '3.951', time: 720 };
  assert.deepEqual(confirmSummary({ service, route, noDestination: true, locale: 'ca', t }), {
    name: 'Taxi Eco',
    price: 'Al taxímetre',
    facts: '4 persones · 2 maletes · En efectiu al taxista',
  });
});

test('confirmSummary: a service with no title or size still reads', () => {
  const bare = { ...service, id: 7, title: null, people: null, luggage: null };
  const s = confirmSummary({ service: bare, route: {}, noDestination: false, locale: 'ca', t });
  assert.equal(s.name, 'Servei 7');
  assert.equal(s.facts, '? persones · ? maletes · En efectiu al taxista');
});

test("driverAddress: street, number and city from Nominatim's address parts", () => {
  const address = {
    house_number: '34',
    road: 'Plaça de les Glòries Catalanes',
    suburb: 'Sant Martí',
    city: 'Barcelona',
  };
  assert.equal(driverAddress({ display_name: GLORIES_34, address }), 'Plaça de les Glòries Catalanes, 34 - Barcelona');
  // No number when the place has none.
  assert.equal(
    driverAddress({ address: { road: 'Carrer de Sants', city: 'Barcelona' } }),
    'Carrer de Sants - Barcelona',
  );
  // No city given: the street and number alone.
  assert.equal(driverAddress({ address: { road: 'Carrer de Sants', house_number: '79' } }), 'Carrer de Sants, 79');
});

test('driverAddress: the city is city, then town, then village, then municipality', () => {
  const road = 'Carrer Major';
  const all = { road, city: 'Badalona', town: 'Sitges', village: 'Begues', municipality: 'Garraf' };
  assert.equal(driverAddress({ address: all }), 'Carrer Major - Badalona');
  assert.equal(driverAddress({ address: { ...all, city: undefined } }), 'Carrer Major - Sitges');
  assert.equal(
    driverAddress({ address: { road, village: 'Begues', municipality: 'Garraf' } }),
    'Carrer Major - Begues',
  );
  assert.equal(driverAddress({ address: { road, municipality: 'Garraf' } }), 'Carrer Major - Garraf');
  // Smaller parts are not a city.
  assert.equal(driverAddress({ address: { road, suburb: 'Sants', county: 'Barcelonès' } }), 'Carrer Major');
});

test('driverAddress: a pedestrian street or a square stands in for a missing road', () => {
  assert.equal(
    driverAddress({ address: { pedestrian: 'La Rambla', house_number: '91', city: 'Barcelona' } }),
    'La Rambla, 91 - Barcelona',
  );
  assert.equal(
    driverAddress({ address: { square: 'Plaça de Catalunya', city: 'Barcelona' } }),
    'Plaça de Catalunya - Barcelona',
  );
  // A road wins over the others.
  assert.equal(driverAddress({ address: { road: 'Carrer de Sants', pedestrian: 'La Rambla' } }), 'Carrer de Sants');
});

test('driverAddress: with no street, the name from the long name, and the city', () => {
  assert.equal(
    driverAddress({ display_name: SANTS, address: { railway: 'Estació de Sants', city: 'Barcelona' } }),
    'Estació de Sants - Barcelona',
  );
  // A town found by its own name is not repeated.
  assert.equal(
    driverAddress({ display_name: 'Sitges, Garraf, Barcelona, Catalunya, Espanya', address: { town: 'Sitges' } }),
    'Sitges',
  );
  // No parts at all: what suggestLabel makes of the long name.
  assert.equal(driverAddress({ display_name: GLORIES_34 }), 'Plaça de les Glòries Catalanes, 34');
  assert.equal(
    driverAddress({ display_name: '41.37900, 2.14040', address: { city: 'Barcelona' } }),
    '41.37900, 2.14040',
  );
  assert.equal(driverAddress(null), '');
});

test('suggestLabel: an address already in the short shape stays whole', () => {
  // What a past booking made here gives back when it is booked again.
  assert.equal(suggestLabel('Carrer de Sants, 79 - Barcelona'), 'Carrer de Sants, 79 - Barcelona');
  assert.equal(suggestLabel('Carrer de Sants - Barcelona'), 'Carrer de Sants - Barcelona');
});

test("suggestFor: the point's short address, else the name from its long address", () => {
  const label = 'Plaça dels Països Catalans - Barcelona';
  assert.equal(suggestFor({ ...origin, label }), label);
  assert.equal(suggestFor(origin), 'Estació de Sants');
  assert.equal(labelFor({ ...origin, label }, null), label);
  // The short address is the suggestion, so it is not kept as a typed label.
  assert.equal(rememberLabel({ ...origin, label }, label), null);
  assert.deepEqual(rememberLabel({ ...origin, label }, 'Estació de Sants'), {
    key: '2.1404,41.379',
    text: 'Estació de Sants',
  });
});

test('driverAddress: a place searched by its name keeps the name when it has no number', () => {
  const station = {
    name: 'Estació de Sants',
    display_name: SANTS,
    address: { railway: 'Estació de Sants', road: 'Plaça dels Països Catalans', city: 'Barcelona' },
  };
  assert.equal(driverAddress(station, { named: true }), 'Estació de Sants - Barcelona');
  // Picked on the map, the name is only what is nearest: the street stays.
  assert.equal(driverAddress(station), 'Plaça dels Països Catalans - Barcelona');
  // With a number the address is what was searched.
  const numbered = { name: 'Mercat', address: { road: 'La Rambla', house_number: '91', city: 'Barcelona' } };
  assert.equal(driverAddress(numbered, { named: true }), 'La Rambla, 91 - Barcelona');
  // A street or a town found by its own name is not repeated.
  const street = { name: 'Carrer Major', address: { road: 'Carrer Major', village: 'Begues' } };
  assert.equal(driverAddress(street, { named: true }), 'Carrer Major - Begues');
  assert.equal(driverAddress({ name: 'Sitges', address: { town: 'Sitges' } }, { named: true }), 'Sitges');
  // No name in the answer: the street.
  assert.equal(driverAddress({ name: '', address: { road: 'Carrer de Sants' } }, { named: true }), 'Carrer de Sants');
});

test('driverAddress: several numbers are joined, and a long street is cut before the number and city', () => {
  const several = driverAddress({ address: { road: 'Carrer de Sants', house_number: '12,14', city: 'Barcelona' } });
  assert.equal(several, 'Carrer de Sants, 12-14 - Barcelona');
  assert.equal(
    driverAddress({ address: { road: 'Carrer de Sants', house_number: '12; 14' } }),
    'Carrer de Sants, 12-14',
  );
  // Sent like this, it is still the suggestion when the booking is read back.
  assert.equal(suggestLabel(several), several);
  const long = driverAddress({ address: { road: 'x'.repeat(LABEL_MAX + 20), house_number: '79', city: 'Barcelona' } });
  assert.equal(long.length, LABEL_MAX);
  assert.ok(long.endsWith('x, 79 - Barcelona'));
});
