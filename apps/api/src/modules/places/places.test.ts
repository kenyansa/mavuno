import { describe, expect, test } from 'vitest';
import { testApp } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';

const { db, owner } = await testDatabase();
const app = await testApp({ db });

const get = async (url: string) => {
  const response = await app.inject(url);
  return { status: response.statusCode, body: response.json<{ id: number; name: string }[]>() };
};

test('every county, constituency and ward is there', async () => {
  const { rows } = await owner.query(`
    SELECT (SELECT count(*)::int FROM counties)       AS counties,
           (SELECT count(*)::int FROM constituencies) AS constituencies,
           (SELECT count(*)::int FROM wards)          AS wards`);
  expect(rows).toEqual([{ counties: 47, constituencies: 290, wards: 1450 }]);
});

test('no county or constituency is empty', async () => {
  const { rows } = await owner.query(`
    SELECT counties.name FROM counties
    LEFT JOIN constituencies ON constituencies.county_id = counties.id
    LEFT JOIN wards ON wards.constituency_id = constituencies.id
    WHERE wards.id IS NULL`);
  expect(rows).toEqual([]);
});

test('ward centres are near the rest of their county', async () => {
  // Catches a swapped longitude and latitude, or a ward matched with the wrong shape.
  const { rows } = await owner.query(`
    WITH placed AS (
      SELECT wards.name, counties.name AS county, centre,
             ST_Centroid(ST_Collect(centre::geometry) OVER (PARTITION BY counties.id))::geography AS middle
      FROM wards
      JOIN constituencies ON constituencies.id = wards.constituency_id
      JOIN counties ON counties.id = constituencies.county_id)
    SELECT name, county, round(ST_Distance(centre, middle) / 1000) AS km
    FROM placed WHERE ST_Distance(centre, middle) > 250000`);
  expect(rows).toEqual([]);
});

test('distance is measured in metres over the ground', async () => {
  const { rows } = await owner.query<{ km: number }>(`
    SELECT ST_Distance(a.centre, b.centre) / 1000 AS km
    FROM wards a, wards b
    JOIN constituencies ON constituencies.id = b.constituency_id
    WHERE a.id = 1 AND constituencies.name = 'Westlands' LIMIT 1`);
  // Mombasa to Nairobi is about 440 km in a straight line.
  expect(rows[0]?.km).toBeGreaterThan(420);
  expect(rows[0]?.km).toBeLessThan(460);
});

describe('choosing a place', () => {
  test('goes from county to constituency to ward', async () => {
    const counties = await get('/api/places/counties');
    expect(counties.body).toHaveLength(47);
    const makueni = counties.body.find((county) => county.name === 'Makueni');
    const constituencies = await get(`/api/places/counties/${makueni?.id ?? 0}/constituencies`);
    expect(constituencies.body.map((place) => place.name)).toContain('Mbooni');
    const mbooni = constituencies.body.find((place) => place.name === 'Mbooni');
    const wards = await get(`/api/places/constituencies/${mbooni?.id ?? 0}/wards`);
    expect(wards.body.map((ward) => ward.name)).toContain('Tulimani');
  });

  test('refuses an ID that is not a number', async () => {
    const response = await app.inject('/api/places/counties/abc/constituencies');
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: { code: 'invalid_input', fields: ['id'] } });
  });
});
