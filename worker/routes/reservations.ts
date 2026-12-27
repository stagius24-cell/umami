import { Hono } from 'hono';
import { z } from 'zod';
import type { WorkerEnv, AppVariables } from '../env';
import type { Reservation, ReservationStatus, Restaurant } from '../../shared/types/domain';
import { mapRestaurantRow } from '../services/db';
import { inferCityFromAddress, inferCountryCodeFromAddress } from '../../shared/data/mapLinks';

const createReservationSchema = z.object({
  restaurantId: z.string().trim().min(1).max(120).nullable().optional(),
  restaurantName: z.string().trim().min(1).max(200),
  nativeName: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  countryCode: z.string().trim().min(2).max(10).optional(),
  reservationAt: z.string().trim().min(1).max(60),
  partySize: z.number().int().min(1).max(50).default(2),
  confirmationCode: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

const updateReservationSchema = z.object({
  restaurantName: z.string().trim().min(1).max(200).optional(),
  nativeName: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  countryCode: z.string().trim().min(2).max(10).optional(),
  reservationAt: z.string().trim().min(1).max(60).optional(),
  partySize: z.number().int().min(1).max(50).optional(),
  confirmationCode: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['upcoming', 'completed', 'cancelled']).optional(),
});

function mapReservationRow(row: Record<string, unknown>): Reservation {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: row.restaurant_id ? String(row.restaurant_id) : null,
    restaurantName: String(row.restaurant_name),
    nativeName: row.native_name ? String(row.native_name) : null,
    address: row.address ? String(row.address) : null,
    city: row.city ? String(row.city) : null,
    countryCode: String(row.country_code || 'US'),
    reservationAt: String(row.reservation_at),
    partySize: Number(row.party_size || 2),
    confirmationCode: row.confirmation_code ? String(row.confirmation_code) : null,
    notes: row.notes ? String(row.notes) : null,
    status: (row.status as ReservationStatus) || 'upcoming',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export const reservationRoutes = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

reservationRoutes.get('/', async (c) => {
  const userId = c.get('user').id;
  const rows = await c.env.DB.prepare(
    `SELECT * FROM reservations WHERE user_id = ? ORDER BY reservation_at ASC, created_at DESC LIMIT 100`,
  )
    .bind(userId)
    .all();

  const reservations = (rows.results ?? []).map((r) => mapReservationRow(r as Record<string, unknown>));
  return c.json({ reservations });
});

reservationRoutes.post('/', async (c) => {
  const userId = c.get('user').id;
  const raw = await c.req.json().catch(() => null);
  const parsed = createReservationSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid reservation details', issues: parsed.error.issues }, 400);
  }

  const input = parsed.data;
  const resolvedCountry = (inferCountryCodeFromAddress(input.address) ?? input.countryCode ?? 'US').toUpperCase();
  const resolvedCity = input.city?.trim() || inferCityFromAddress(input.address) || null;
  const now = new Date().toISOString();
  let linkedRestaurant: Restaurant | null = null;
  let restaurantId: string | null = input.restaurantId ?? null;

  if (restaurantId) {
    const existing = await c.env.DB.prepare(
      `SELECT * FROM restaurants WHERE id = ? AND user_id = ?`,
    )
      .bind(restaurantId, userId)
      .first();
    if (!existing) {
      return c.json({ error: 'Referenced restaurant not found' }, 404);
    }
    linkedRestaurant = mapRestaurantRow(existing as Record<string, unknown>);
  } else {
    // Check if the user already has a saved restaurant with the same name & city
    const existingByName = await c.env.DB.prepare(
      `SELECT * FROM restaurants WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1`,
    )
      .bind(userId, input.restaurantName)
      .first();

    if (existingByName) {
      linkedRestaurant = mapRestaurantRow(existingByName as Record<string, unknown>);
      restaurantId = linkedRestaurant.id;
    } else {
      restaurantId = crypto.randomUUID();
      await c.env.DB.prepare(
        `INSERT INTO restaurants (
          id, user_id, name, native_name, country_code, city, formatted_address,
          is_dev_fixture, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
        .bind(
          restaurantId,
          userId,
          input.restaurantName,
          input.nativeName ?? null,
          resolvedCountry,
          resolvedCity,
          input.address ?? null,
          now,
          now,
        )
        .run();

      const createdRest = await c.env.DB.prepare(`SELECT * FROM restaurants WHERE id = ? AND user_id = ?`)
        .bind(restaurantId, userId)
        .first();
      if (createdRest) {
        linkedRestaurant = mapRestaurantRow(createdRest as Record<string, unknown>);
      }
    }
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO reservations (
      id, user_id, restaurant_id, restaurant_name, native_name, address, city,
      country_code, reservation_at, party_size, confirmation_code, notes,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upcoming', ?, ?)`,
  )
    .bind(
      id,
      userId,
      restaurantId,
      input.restaurantName,
      input.nativeName ?? null,
      input.address ?? null,
      resolvedCity,
      resolvedCountry,
      input.reservationAt,
      input.partySize,
      input.confirmationCode ?? null,
      input.notes ?? null,
      now,
      now,
    )
    .run();

  const row = await c.env.DB.prepare(`SELECT * FROM reservations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first();

  return c.json(
    {
      reservation: mapReservationRow(row as Record<string, unknown>),
      restaurant: linkedRestaurant,
    },
    201,
  );
});

reservationRoutes.patch('/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(`SELECT * FROM reservations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first();
  if (!existing) {
    return c.json({ error: 'Reservation not found' }, 404);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = updateReservationSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid reservation update', issues: parsed.error.issues }, 400);
  }

  const current = mapReservationRow(existing as Record<string, unknown>);
  const input = parsed.data;
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    `UPDATE reservations SET
      restaurant_name = ?,
      native_name = ?,
      address = ?,
      city = ?,
      country_code = ?,
      reservation_at = ?,
      party_size = ?,
      confirmation_code = ?,
      notes = ?,
      status = ?,
      updated_at = ?
     WHERE id = ? AND user_id = ?`,
  )
    .bind(
      input.restaurantName ?? current.restaurantName,
      input.nativeName === undefined ? current.nativeName : input.nativeName,
      input.address === undefined ? current.address : input.address,
      input.city === undefined ? current.city : input.city,
      (input.countryCode ?? current.countryCode).toUpperCase(),
      input.reservationAt ?? current.reservationAt,
      input.partySize ?? current.partySize,
      input.confirmationCode === undefined ? current.confirmationCode : input.confirmationCode,
      input.notes === undefined ? current.notes : input.notes,
      input.status ?? current.status,
      now,
      id,
      userId,
    )
    .run();

  const updated = await c.env.DB.prepare(`SELECT * FROM reservations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first();
  return c.json({ reservation: mapReservationRow(updated as Record<string, unknown>) });
});

reservationRoutes.delete('/:id', async (c) => {
  const userId = c.get('user').id;
  const id = c.req.param('id');
  const res = await c.env.DB.prepare(`DELETE FROM reservations WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .run();
  if (!res.meta.changes) {
    return c.json({ error: 'Reservation not found' }, 404);
  }
  return c.json({ ok: true });
});
