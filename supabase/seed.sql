insert into public.allowed_emails (email) values ('equipo@example.com') on conflict do nothing;

insert into public.brands (name, color, timezone) values
  ('Freeleads', '#2563EB', 'America/Mexico_City'),
  ('SEAL Internacional', '#0F766E', 'America/Mexico_City'),
  ('Freepi', '#7C3AED', 'America/Mexico_City'),
  ('Freeby', '#EA580C', 'America/Mexico_City');
