-- Sail Academy race, version 2: spinnaker and a more natural wind.
-- Mirrors src/academy/games/race/sim.ts (windAt, spinFactor, step, simulate); supabase/tests/race.test.ts
-- checks that browser and server reach identical results. Run once in the Supabase SQL editor after
-- 0003/0004 (safe to run more than once). Course data does not change: the new wind is seeded from the
-- existing wind parameters of each course.
--
-- * Wind: irregular oscillations, a slow persistent trend, slow gusts and puff/lull patches drifting
--   downwind, all from a small integer hash (exact in doubles and bigint) instead of fixed sines.
-- * Spinnaker: helm log codes 360 (hoist) and 361 (drop) next to the headings 0-359. Hoisting takes
--   8 s and dropping 6 s at 90% speed; flying it scales the polar by race_spin(TWA); a gybe with it up
--   keeps only 80% of the speed.
-- * New clients submit with race_submit_v2. The old race_submit (v1 helm logs, old wind) now refuses,
--   so a cached old page cannot post a time computed under different rules. Existing scoreboard
--   entries stay: they were valid when sailed.

-- Pseudo-random value in [0, 1) for knot i of a noise channel (sim.ts noiseHash).
create or replace function public.race_hash(seed bigint, i bigint) returns float8
language plpgsql immutable as $$
declare
  h bigint := ((seed + i * 7919) % 65521 + 65521) % 65521;
begin
  h := (h * h + 12345) % 65521;
  h := (h * h + 54321) % 65521;
  return h::float8 / 65521;
end $$;

-- Smooth random curve through knots every k seconds, Catmull-Rom (sim.ts smoothNoise).
create or replace function public.race_noise(seed bigint, t float8, k float8) returns float8
language plpgsql immutable as $$
declare
  i bigint := floor(t / k)::bigint;
  u float8 := (t - i * k) / k;
  p0 float8 := 2 * public.race_hash(seed, i - 1) - 1;
  p1 float8 := 2 * public.race_hash(seed, i) - 1;
  p2 float8 := 2 * public.race_hash(seed, i + 1) - 1;
  p3 float8 := 2 * public.race_hash(seed, i + 2) - 1;
  u2 float8 := u * u;
  u3 float8 := u2 * u;
begin
  return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (3 * p1 - p0 - 3 * p2 + p3) * u3);
end $$;

-- Value noise on a unit grid: puff and lull patches (sim.ts patchNoise).
create or replace function public.race_patch(seed bigint, u float8, v float8) returns float8
language plpgsql immutable as $$
declare
  i bigint := floor(u)::bigint;
  j bigint := floor(v)::bigint;
  fu float8 := u - i;
  fv float8 := v - j;
  su float8 := fu * fu * (3 - 2 * fu);
  sv float8 := fv * fv * (3 - 2 * fv);
  h00 float8 := public.race_hash(seed + j * 313, i);
  h10 float8 := public.race_hash(seed + j * 313, i + 1);
  h01 float8 := public.race_hash(seed + (j + 1) * 313, i);
  h11 float8 := public.race_hash(seed + (j + 1) * 313, i + 1);
  a float8 := h00 + (h10 - h00) * su;
  b float8 := h01 + (h11 - h01) * su;
begin
  return a + (b - a) * sv;
end $$;

-- Course wind as a flat array for race_wind:
--  1 dir, 2 speed, 3-5 shift 1 (amplitude, knot spacing, seed), 6-8 shift 2, 9 spatialAmp, 10 spatialWave,
--  11-13 gust (fraction, knot spacing, seed), 14-17 puff (fraction, length, drift time, width), 18 puff seed.
create or replace function public.race_wind_params(w jsonb) returns float8[]
language sql immutable as $$
  select array[
    (w ->> 'dir')::float8,
    (w ->> 'speed')::float8,
    coalesce((w #>> '{shifts,0,0}')::float8, 0),
    coalesce((w #>> '{shifts,0,1}')::float8, 1),
    floor(coalesce((w #>> '{shifts,0,2}')::float8, 0) * 1000 + 0.5),
    coalesce((w #>> '{shifts,1,0}')::float8, 0),
    coalesce((w #>> '{shifts,1,1}')::float8, 1),
    floor(coalesce((w #>> '{shifts,1,2}')::float8, 0) * 1000 + 0.5),
    (w ->> 'spatialAmp')::float8,
    (w ->> 'spatialWave')::float8,
    (w #>> '{gust,0}')::float8,
    (w #>> '{gust,1}')::float8,
    floor((w #>> '{gust,2}')::float8 * 1000 + 0.5),
    (w #>> '{puff,0}')::float8,
    (w #>> '{puff,1}')::float8,
    (w #>> '{puff,2}')::float8,
    (w #>> '{puff,3}')::float8,
    floor((w #>> '{puff,4}')::float8 * 1000 + 0.5)
  ]::float8[]
$$;

-- Wind at time t and place (x, y): array[from-direction deg, speed kn] (sim.ts windAt).
create or replace function public.race_wind(w float8[], t float8, x float8, y float8) returns float8[]
language plpgsql immutable as $$
declare
  two_pi constant float8 := 2 * pi();
  a float8 := w[1] * pi() / 180;
  cr float8 := x * cos(a) - y * sin(a);
  al float8 := -(x * sin(a) + y * cos(a));
  gseed bigint := w[13]::bigint;
  d float8 := w[1];
  patch float8;
  s float8;
begin
  d := d + w[3] * 0.7 * public.race_noise(gseed + 101, t, 600);
  d := d + w[3] * public.race_noise(w[5]::bigint, t, w[4]);
  d := d + w[6] * 0.5 * public.race_noise(w[8]::bigint, t, w[7]);
  d := d + w[9] * sin((two_pi * cr) / w[10]);
  patch := public.race_patch(w[18]::bigint, (al - (t * w[15]) / w[16]) / (w[15] * 0.5), cr / (w[17] * 0.5));
  s := w[2] * (1 + w[11] * public.race_noise(gseed, t, w[12]) + w[14] * 1.2 * (patch - 0.5));
  return array[public.race_q(public.race_n360(d), 1e6), public.race_q(s, 1e6)];
end $$;

-- Spinnaker speed factor by true wind angle (sim.ts spinFactor / SPIN).
create or replace function public.race_spin(twa_abs float8) returns float8
language plpgsql immutable as $$
declare
  tw float8[] := array[90, 100, 115, 135, 155, 180]::float8[];
  f float8[] := array[0.55, 0.85, 1.08, 1.16, 1.2, 1.17]::float8[];
  i int := 1;
begin
  if twa_abs <= tw[1] then return f[1]; end if;
  while i < 5 and tw[i + 1] < twa_abs loop i := i + 1; end loop;
  return f[i] + ((f[i + 1] - f[i]) * (twa_abs - tw[i])) / (tw[i + 1] - tw[i]);
end $$;

-- Re-sails a race (mirror of sim.ts simulate/step).
create or replace function public.race_simulate(c jsonb, events jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare
  prestart constant int := 60;
  time_limit constant int := 1800;
  turn_rate constant float8 := 12;
  accel constant float8 := 0.3;
  max_speed constant float8 := 4.5;
  ray_len constant float8 := 400;
  spin_hoist constant int := 8;
  spin_drop constant int := 6;
  spin_work constant float8 := 0.9;
  spin_gybe_keep constant float8 := 0.8;
  -- wind (see race_wind for the layout)
  wv float8[] := public.race_wind_params(c -> 'wind');
  wr float8[];
  -- geometry
  rx float8[] := '{}';
  ry float8[] := '{}';
  r_start int[] := '{}';
  r_len int[] := '{}';
  r_poly int[] := '{}';
  n_poly int := 0;
  b0 float8 := (c #>> '{bounds,0}')::float8;
  b1 float8 := (c #>> '{bounds,1}')::float8;
  b2 float8 := (c #>> '{bounds,2}')::float8;
  b3 float8 := (c #>> '{bounds,3}')::float8;
  cmx float8 := (c #>> '{start,committee,0}')::float8;
  cmy float8 := (c #>> '{start,committee,1}')::float8;
  pnx float8 := (c #>> '{start,pin,0}')::float8;
  pny float8 := (c #>> '{start,pin,1}')::float8;
  -- legs after the start: kind 1 = mark, 2 = gate, 3 = finish
  lk int[] := '{}';
  lax float8[] := '{}';
  lay float8[] := '{}';
  lbx float8[] := '{}';
  lby float8[] := '{}';
  ldx float8[] := '{}';
  ldy float8[] := '{}';
  lside float8[] := '{}';
  n_legs int := 0;
  lj jsonb;
  -- land/water grid (sea courses)
  has_mask boolean := c ? 'mask';
  m_x0 float8 := (c #>> '{mask,x0}')::float8;
  m_y0 float8 := (c #>> '{mask,y0}')::float8;
  m_cell float8 := (c #>> '{mask,cell}')::float8;
  m_nx int := (c #>> '{mask,nx}')::int;
  m_ny int := (c #>> '{mask,ny}')::int;
  m_coarse int := (c #>> '{mask,coarse}')::int;
  m_bits bytea;
  m_dist bytea;
  m_cn int;
  mix int; miy int; midx int; mv int;
  pre_sign float8 := (c ->> 'preSign')::float8;
  -- state
  t int := -prestart;
  x float8 := (c #>> '{boat,x}')::float8;
  y float8 := (c #>> '{boat,y}')::float8;
  heading float8 := (c #>> '{boat,heading}')::float8;
  speed float8;
  leg int := 0; -- 0 start, i = sailing to legs[i], n_legs + 1 = finished
  ocs boolean := false;
  status text := 'racing';
  tacks int := 0;
  gybes int := 0;
  dist_sailed float8 := 0;
  side int;
  next_land int := -prestart;
  finish_time float8 := null;
  -- loop helpers
  target float8;
  ev_count int := coalesce(jsonb_array_length(events), 0);
  ev int := 0;
  ev_tick int;
  k int;
  nx float8; ny float8; nh float8; nspeed float8;
  diff float8; turn float8; twa float8; vt float8; h float8; nside int;
  dir float8; tws float8;
  -- spinnaker: 1 up / 0 down, the crew's order and seconds of hoist/drop work left
  spin int := 0;
  spin_want int := 0;
  spin_t int := 0;
  spin_gybe boolean;
  cmd float8;
  fct float8;
  i int; jj int; ri int; s0 int; n int; p int;
  xi float8; yi float8; xj float8; yj float8; dx float8; dy float8; len2 float8; f float8; ex float8; ey float8; d float8;
  in_water boolean; in_poly boolean; ring_in boolean; land_hit boolean; min_d float8; cur_poly int;
  rdx float8; rdy float8;
  before_side int; after_side int; hit float8;
  sx float8; sy float8; den float8; tt float8; uu float8; sax float8; say float8; sbx float8; sby float8;
  poly jsonb; ring jsonb; pt jsonb;
begin
  for poly in select value from jsonb_array_elements(c -> 'water') loop
    for ring in select value from jsonb_array_elements(poly) loop
      r_start := r_start || coalesce(array_length(rx, 1), 0) + 1;
      r_len := r_len || jsonb_array_length(ring);
      r_poly := r_poly || n_poly;
      for pt in select value from jsonb_array_elements(ring) loop
        rx := rx || (pt ->> 0)::float8;
        ry := ry || (pt ->> 1)::float8;
      end loop;
    end loop;
    n_poly := n_poly + 1;
  end loop;
  for ring in select value from jsonb_array_elements(c -> 'land') loop
    r_start := r_start || coalesce(array_length(rx, 1), 0) + 1;
    r_len := r_len || jsonb_array_length(ring);
    r_poly := r_poly || -1;
    for pt in select value from jsonb_array_elements(ring) loop
      rx := rx || (pt ->> 0)::float8;
      ry := ry || (pt ->> 1)::float8;
    end loop;
  end loop;
  for lj in select value from jsonb_array_elements(c -> 'legs') loop
    if lj ->> 'kind' = 'mark' then
      lk := lk || 1;
      lax := lax || (lj #>> '{at,0}')::float8;
      lay := lay || (lj #>> '{at,1}')::float8;
      lbx := lbx || 0::float8;
      lby := lby || 0::float8;
      ldx := ldx || (lj #>> '{ray,0}')::float8;
      ldy := ldy || (lj #>> '{ray,1}')::float8;
      lside := lside || (lj ->> 'side')::float8;
    else
      lk := lk || case when lj ->> 'kind' = 'finish' then 3 else 2 end;
      lax := lax || (lj #>> '{a,0}')::float8;
      lay := lay || (lj #>> '{a,1}')::float8;
      lbx := lbx || (lj #>> '{b,0}')::float8;
      lby := lby || (lj #>> '{b,1}')::float8;
      ldx := ldx || (lj #>> '{dir,0}')::float8;
      ldy := ldy || (lj #>> '{dir,1}')::float8;
      lside := lside || 0::float8;
    end if;
  end loop;
  n_legs := coalesce(array_length(lk, 1), 0);
  if has_mask then
    m_bits := decode(c #>> '{mask,bits}', 'base64');
    m_dist := decode(c #>> '{mask,dist}', 'base64');
    m_cn := ceil(m_nx::float8 / m_coarse)::int;
  end if;

  -- wind at the boat for the initial speed
  wr := public.race_wind(wv, t, x, y);
  dir := wr[1];
  tws := wr[2];
  twa := race_n180(dir - heading);
  speed := race_q((race_polar(abs(twa), tws) * 1852) / 3600, 1e6);
  side := case when twa >= 0 then 1 else -1 end;
  target := heading;

  while status = 'racing' loop
    -- helm commands for this second
    while ev < ev_count loop
      ev_tick := (events -> ev ->> 0)::int;
      exit when ev_tick > t;
      if ev_tick = t then
        cmd := (events -> ev ->> 1)::float8;
        if cmd = 360 then spin_want := 1;
        elsif cmd = 361 then spin_want := 0;
        else target := cmd;
        end if;
      end if;
      ev := ev + 1;
    end loop;

    k := t;
    diff := race_n180(target - heading);
    turn := case when diff > turn_rate then turn_rate when diff < -turn_rate then -turn_rate else diff end;
    nh := race_q(race_n360(heading + turn), 1e6);

    -- wind at the old position and time k
    wr := public.race_wind(wv, k, x, y);
    dir := wr[1];
    tws := wr[2];

    twa := race_n180(dir - nh);
    if spin_t = 0 and spin_want <> spin then
      spin_t := case when spin_want = 1 then spin_hoist else spin_drop end;
    end if;
    fct := case when spin_t > 0 then spin_work when spin = 1 then public.race_spin(abs(twa)) else 1::float8 end;
    vt := (race_polar(abs(twa), tws) * fct * 1852) / 3600;
    nspeed := race_q(speed + (vt - speed) * accel, 1e6);
    h := nh * pi() / 180;
    nx := race_q(x + nspeed * sin(h), 1e3);
    ny := race_q(y + nspeed * cos(h), 1e3);

    nside := case when twa > 0 then 1 when twa < 0 then -1 else side end;
    spin_gybe := false;
    if nside <> side then
      if k >= 0 then
        if abs(twa) < 90 then tacks := tacks + 1; else gybes := gybes + 1; end if;
      end if;
      spin_gybe := abs(twa) >= 90 and spin = 1;
      side := nside;
    end if;
    if k >= 0 then dist_sailed := race_q(dist_sailed + nspeed, 1e3); end if;
    if spin_gybe then nspeed := race_q(nspeed * spin_gybe_keep, 1e6); end if;
    if spin_t > 0 then
      spin_t := spin_t - 1;
      if spin_t = 0 then spin := 1 - spin; end if;
    end if;

    -- keep the old position for the crossing tests
    sx := x; sy := y;
    x := nx; y := ny; heading := nh; speed := nspeed; t := k + 1;

    if x < b0 or x > b2 or y < b1 or y > b3 then
      status := 'outside';
      exit;
    end if;

    if t >= next_land then
      in_water := false;
      land_hit := false;
      min_d := 'Infinity'::float8;
      cur_poly := -2;
      in_poly := false;
      if has_mask then
        mix := floor((x - m_x0) / m_cell)::int;
        miy := floor((y - m_y0) / m_cell)::int;
        if mix < 0 or miy < 0 or mix >= m_nx or miy >= m_ny then
          in_water := false;
          min_d := 0;
        else
          midx := miy * m_nx + mix;
          in_water := (get_byte(m_bits, midx >> 3) & (1 << (midx & 7))) <> 0;
          mv := get_byte(m_dist, (miy / m_coarse) * m_cn + (mix / m_coarse));
          min_d := (case when mv > 1 then mv - 1 else 0 end) * m_cell;
        end if;
      end if;
      for ri in 1 .. case when has_mask then 0 else coalesce(array_length(r_start, 1), 0) end loop
        p := r_poly[ri];
        if p <> cur_poly then
          if cur_poly >= 0 and in_poly then in_water := true; end if;
          cur_poly := p;
          in_poly := false;
        end if;
        s0 := r_start[ri];
        n := r_len[ri];
        ring_in := false;
        jj := n - 1;
        for i in 0 .. n - 1 loop
          xi := rx[s0 + i]; yi := ry[s0 + i];
          xj := rx[s0 + jj]; yj := ry[s0 + jj];
          if ((yi > y) <> (yj > y)) and x < ((xj - xi) * (y - yi)) / (yj - yi) + xi then ring_in := not ring_in; end if;
          dx := xi - xj; dy := yi - yj;
          len2 := dx * dx + dy * dy;
          f := case when len2 > 0 then ((x - xj) * dx + (y - yj) * dy) / len2 else 0 end;
          if f < 0 then f := 0; elsif f > 1 then f := 1; end if;
          ex := xj + f * dx - x; ey := yj + f * dy - y;
          d := sqrt(ex * ex + ey * ey);
          if d < min_d then min_d := d; end if;
          jj := i;
        end loop;
        if p >= 0 then
          if ring_in then in_poly := not in_poly; end if;
        elsif ring_in then
          land_hit := true;
        end if;
      end loop;
      if cur_poly >= 0 and in_poly then in_water := true; end if;
      -- islands mapped separately as land
      if land_hit then in_water := false; end if;
      if not in_water then
        status := 'crashed';
        exit;
      end if;
      next_land := t + greatest(1, floor(min_d / max_speed)::int);
    end if;

    if leg = 0 then
      before_side := case when ((pnx - cmx) * (sy - cmy) - (pny - cmy) * (sx - cmx)) * pre_sign > 0 then -1 else 1 end;
      after_side := case when ((pnx - cmx) * (y - cmy) - (pny - cmy) * (x - cmx)) * pre_sign > 0 then -1 else 1 end;
      if k < 0 then
        if t = 0 and after_side = 1 then ocs := true; end if;
      elsif ocs then
        if after_side = -1 then ocs := false; end if;
      elsif before_side = -1 and after_side = 1 then
        sax := cmx; say := cmy; sbx := pnx; sby := pny;
        hit := -1;
        den := (x - sx) * (sby - say) - (y - sy) * (sbx - sax);
        if den <> 0 then
          tt := ((sax - sx) * (sby - say) - (say - sy) * (sbx - sax)) / den;
          uu := ((sax - sx) * (y - sy) - (say - sy) * (x - sx)) / den;
          if tt >= 0 and tt <= 1 and uu >= 0 and uu <= 1 then hit := tt; end if;
        end if;
        if hit >= 0 then leg := 1; end if;
      end if;
    elsif leg <= n_legs then
      sax := lax[leg]; say := lay[leg];
      if lk[leg] = 1 then
        rdx := ldx[leg]; rdy := ldy[leg];
        sbx := sax + rdx * ray_len; sby := say + rdy * ray_len;
      else
        sbx := lbx[leg]; sby := lby[leg];
      end if;
      hit := -1;
      den := (x - sx) * (sby - say) - (y - sy) * (sbx - sax);
      if den <> 0 then
        tt := ((sax - sx) * (sby - say) - (say - sy) * (sbx - sax)) / den;
        uu := ((sax - sx) * (y - sy) - (say - sy) * (x - sx)) / den;
        if tt >= 0 and tt <= 1 and uu >= 0 and uu <= 1 then hit := tt; end if;
      end if;
      if lk[leg] = 1 then
        if hit >= 0 and lside[leg] * (rdx * (y - sy) - rdy * (x - sx)) > 0 then leg := leg + 1; end if;
      elsif hit >= 0 and (x - sx) * ldx[leg] + (y - sy) * ldy[leg] > 0 then
        if lk[leg] = 3 then
          leg := leg + 1;
          status := 'finished';
          finish_time := race_q(k + hit, 10);
          exit;
        end if;
        leg := leg + 1;
      end if;
    end if;
    if t >= time_limit then status := 'timeout'; end if;
  end loop;

  return jsonb_build_object(
    'status', status,
    'time', finish_time,
    'tacks', tacks,
    'gybes', gybes,
    'distance', floor(dist_sailed + 0.5)::int,
    'ticks', t
  );
end $$;

/** Re-sails the race from the helm commands (headings and spinnaker orders) and records a finish on the course's scoreboard. */
create or replace function public.race_submit_v2(p_session uuid, p_events jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.race_sessions%rowtype;
  course jsonb;
  res jsonb;
  ev jsonb;
  prev int := -1000;
  tick int;
  hdg int;
  elapsed float8;
  needed float8;
  t numeric(7, 1);
  existing public.race_results%rowtype;
  row_id uuid;
  rank int;
  on_board boolean := false;
  improved boolean := false;
  had_existing boolean := false;
begin
  select * into s from public.race_sessions where id = p_session for update;
  if not found or s.submitted_at is not null then
    raise exception 'race: unknown or used session' using errcode = '22023';
  end if;
  update public.race_sessions set submitted_at = now() where id = p_session;

  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 4000 then
    raise exception 'race: invalid helm log' using errcode = '22023';
  end if;
  for ev in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(ev) <> 'array' or jsonb_array_length(ev) <> 2
       or jsonb_typeof(ev -> 0) <> 'number' or jsonb_typeof(ev -> 1) <> 'number' then
      raise exception 'race: invalid helm log' using errcode = '22023';
    end if;
    tick := (ev ->> 0)::numeric::int;
    hdg := (ev ->> 1)::numeric::int;
    if (ev ->> 0)::numeric <> tick or (ev ->> 1)::numeric <> hdg or tick < -60 or tick > 1800 or hdg < 0 or hdg > 361 or tick < prev then
      raise exception 'race: invalid helm log' using errcode = '22023';
    end if;
    prev := tick;
  end loop;

  select data into course from public.race_courses where id = s.course_id;
  res := public.race_simulate(course, p_events);

  -- The browser plays at 8 simulated seconds per real second: a result can't arrive much sooner.
  elapsed := extract(epoch from now() - s.started_at);
  needed := ((res ->> 'ticks')::float8 + 60) / 8 * 0.7;
  if elapsed < needed then
    return res || jsonb_build_object('accepted', false, 'reason', 'too-fast');
  end if;
  if elapsed > 7200 then
    return res || jsonb_build_object('accepted', false, 'reason', 'expired');
  end if;
  if res ->> 'status' <> 'finished' then
    return res || jsonb_build_object('accepted', true);
  end if;

  t := (res ->> 'time')::numeric;
  select * into existing from public.race_results
   where course_id = s.course_id and lower(name) = lower(s.name) and source = 'race'
   order by time_s limit 1;
  had_existing := found;
  if had_existing then
    row_id := existing.id;
    if t < existing.time_s then
      update public.race_results
         set time_s = t, tacks = (res ->> 'tacks')::int, gybes = (res ->> 'gybes')::int,
             distance_m = (res ->> 'distance')::int, name = s.name, created_at = now()
       where id = existing.id;
      improved := true;
    end if;
  else
    insert into public.race_results (course_id, name, time_s, tacks, gybes, distance_m)
    values (s.course_id, s.name, t, (res ->> 'tacks')::int, (res ->> 'gybes')::int, (res ->> 'distance')::int)
    returning id into row_id;
    improved := true;
  end if;

  on_board := exists (select 1 from public.race_results where id = row_id);
  select count(*) + 1 into rank from public.race_results where course_id = s.course_id and time_s < t;

  return res || jsonb_build_object(
    'accepted', true,
    'rank', rank,
    'on_board', on_board,
    'personal_best', not had_existing or improved,
    'best_time', case when improved then t else existing.time_s end,
    'board_size', (select count(*) from public.race_results where course_id = s.course_id)
  );
end $$;


/** Version 1 helm logs were sailed in the old wind without a spinnaker: ask the player to reload. */
create or replace function public.race_submit(p_session uuid, p_events jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'race: outdated client, please reload the page' using errcode = '22023';
end $$;

revoke all on function public.race_hash(bigint, bigint) from public;
revoke all on function public.race_noise(bigint, float8, float8) from public;
revoke all on function public.race_patch(bigint, float8, float8) from public;
revoke all on function public.race_wind_params(jsonb) from public;
revoke all on function public.race_wind(float8[], float8, float8, float8) from public;
revoke all on function public.race_spin(float8) from public;
revoke all on function public.race_simulate(jsonb, jsonb) from public;
revoke all on function public.race_submit(uuid, jsonb) from public;
revoke all on function public.race_submit_v2(uuid, jsonb) from public;
grant execute on function public.race_submit(uuid, jsonb) to anon, authenticated;
grant execute on function public.race_submit_v2(uuid, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
