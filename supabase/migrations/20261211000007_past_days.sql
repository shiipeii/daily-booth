-- daily booth: fill in past days.
--
-- 1. past_day(date): returns (creating if needed) my couple's row for a past
--    date, so a missed day can get a photo from the camera roll. it's created
--    with the ping already marked sent, so no late ping goes out.
-- 2. selfie alerts only fire for today's photos, not filled-in past days.

create or replace function public.past_day(p_date date)
returns public.days
language plpgsql security definer
set search_path = public
as $$
declare
  c public.couples;
  today date;
  r public.days;
begin
  select * into c from public.couples where id = public.my_couple_id();
  if not found then
    raise exception 'not in a couple yet';
  end if;

  today := (now() at time zone c.timezone)::date;
  if p_date > today then
    raise exception 'that day hasn''t happened yet';
  end if;
  if p_date = today then
    return public.ensure_day(c.id);
  end if;

  insert into public.days (couple_id, local_date, ping_at, ping_sent_at)
  select c.id, p_date, x.t, x.t
  from (select public.random_ping_at(c, p_date) as t) x
  on conflict (couple_id, local_date) do nothing;

  select * into r from public.days where couple_id = c.id and local_date = p_date;
  return r;
end;
$$;

revoke all on function public.past_day(date) from public, anon;
grant execute on function public.past_day(date) to authenticated;

-- selfie alerts: today only
create or replace function public.notify_partner_on_photo()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if exists (
       select 1 from public.days d
       join public.couples c on c.id = d.couple_id
       where d.id = new.day_id
         and d.mode = 'apart'
         and d.local_date = (now() at time zone c.timezone)::date
     )
     and not exists (
       select 1 from public.photos
       where day_id = new.day_id and taken_by = new.taken_by and id <> new.id
     )
     and exists (select 1 from vault.decrypted_secrets where name = 'cron_secret')
  then
    perform net.http_post(
      url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
                 || '/functions/v1/notify',
      headers := jsonb_build_object(
                   'content-type', 'application/json',
                   'x-cron-secret',
                   (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
                 ),
      body    := jsonb_build_object('photo_id', new.id)
    );
  end if;
  return new;
end;
$$;
