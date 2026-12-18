-- Meal-plan recipe database (Supabase / Postgres). Public read-only; writes only with the service_role key
-- (tools/supabase_sync.py). Source edits: tools/recipes/*.json -> validator -> this database -> static snapshot.

create table if not exists cuisine (
  id   text primary key,
  name text not null
);

create table if not exists ingredient (
  id      text primary key,
  name    text not null,
  aisle   text not null,
  kcal    real not null, protein real not null, carbs real not null, fat real not null, fibre real not null,
  flags   text[] not null default '{}',          -- meat poultry pork fish shellfish dairy egg honey gluten alcohol soy nuts peanut sesame
  gf_alt  text references ingredient(id) deferrable initially deferred
);

create table if not exists recipe (
  id            text primary key,
  cuisine_id    text not null references cuisine(id),
  name          text not null,
  description   text not null default '',
  slot          text not null check (slot in ('breakfast','lunch','dinner','snack')),
  also_slots    text[] not null default '{}',
  season        text not null check (season in ('all','winter','summer')),
  batch         text not null check (batch in ('full','partial','fresh')),
  keeps_days    int,
  freezes       boolean not null default false,
  cook_servings int not null default 1,
  taste_flags   text[] not null default '{}',     -- spicy acidic rich
  diet_specific text,                            -- pescatarian | omnivore (fish-only / meat-only dishes)
  default_diet  text not null,
  note          text
);

create table if not exists recipe_ingredient (
  recipe_id     text not null references recipe(id) on delete cascade,
  pos           int  not null,
  ingredient_id text not null references ingredient(id),
  grams         real not null,
  primary key (recipe_id, pos)
);

create table if not exists step (
  recipe_id   text not null references recipe(id) on delete cascade,
  id          text not null,
  pos         int  not null,
  phase       text not null check (phase in ('batch','serve')),
  text        text not null,
  active_min  real not null,                     -- hands-on minutes (the cook is busy)
  passive_min real not null,                     -- background minutes after the hands-on part
  equip       text,                              -- hob | micro | oven:<C>
  overnight   boolean not null default false,    -- done the evening before; never counted in Sunday/meal time
  after       text[] not null default '{}',      -- real dependencies (step ids)
  with_prev   boolean not null default false,    -- runs straight after after[0] (parts of one split step)
  end_text    text,                              -- spoken when the background part ends (voice cooking mode)
  doneness    boolean not null default false,    -- end judged by a look/feel cue: the app offers +2/+5 min
  checks      jsonb not null default '[]',       -- reminders during the wait: [{at: 0.5 | every: 7, text}]
  primary key (recipe_id, id)
);

create table if not exists variant (
  recipe_id text not null references recipe(id) on delete cascade,
  id        text not null,
  type      text not null check (type in ('vegan','vegetarian','pescatarian','meat','pork','alcohol','spice','other')),
  label     text not null default '',
  diet      text not null,                       -- resulting diet of this version
  spec      jsonb not null,                      -- replace/add/remove/steps/add_steps/remove_steps
  primary key (recipe_id, id)
);

create table if not exists recipe_macro (
  recipe_id  text not null references recipe(id) on delete cascade,
  variant_id text not null,                      -- 'default' or variant id
  kcal real, protein real, carbs real, fat real, fibre real,
  batch_min real, serve_min real,
  primary key (recipe_id, variant_id)
);

-- translations of every user-facing text: key like r.<recipe>.name / r.<recipe>.desc / r.<recipe>.s.<step>
-- / r.<recipe>.s.<step>.end / r.<recipe>.s.<step>.check.<n> (same under .v.<variant>.)
-- / r.<recipe>.v.<variant>.label / r.<recipe>.v.<variant>.s.<step> / i.<ingredient>; lang en|fr|ar
-- / i.<ingredient>.n (+ .n.<form>: pl, crumbs...) = the noun used to fill {ingredient} slots.
-- Recipe names, variant labels, step texts and their text_i18n rows are raw templates that may contain slots
-- ({bulgur}, {pasta.spaghetti|spaghetti}); the engine renders them per version (tools/recipes/SCHEMA.md).
create table if not exists text_i18n (
  key  text not null,
  lang text not null check (lang in ('en','fr','ar')),
  text text not null,
  primary key (key, lang)
);

create table if not exists meta (key text primary key, value text);

-- ingredient-linked steps (phase 2, docs/ingredient-steps-feasibility.md); idempotent for existing projects.
-- recipe.swap = {gf_alt: {id: id|null}, gf_exclude: bool, name_by: {"a:b": name}}; step.prep = {of, use, cool?, then?,
-- boil?} (template of the resolved ingredient); step.by_sub = the step's `by` = {"a:b": {field overrides, add: [steps],
-- after_add: [ids]}}; the templates themselves ship as meta key 'preps' (tools/recipes/preps.json).
alter table recipe add column if not exists swap jsonb;
alter table step add column if not exists prep jsonb;
alter table step add column if not exists by_sub jsonb;

-- read-only public access (anon key in the browser); no insert/update/delete policies => only service_role writes
do $$
declare t text;
begin
  foreach t in array array['cuisine','ingredient','recipe','recipe_ingredient','step','variant','recipe_macro','text_i18n','meta']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "public read" on %I', t);
    execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- user data (accounts, docs/accounts.md)
-- One row per signed-in user: the site's preferences (dietary preferences and restrictions, favourites,
-- extra dishes) plus the generator seeds, as jsonb. No health data.
create table if not exists profile (
  user_id    uuid primary key references auth.users on delete cascade,
  prefs      jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- per-account ingredient switches (My ingredients page): {source ingredient id: target id}, absent = no switch
alter table profile add column if not exists switches jsonb not null default '{}';

-- The user's changes to the generated week: week_key = season ("winter" / "summer"), cell = "<day>.<slot>".
create table if not exists plan_edit (
  user_id  uuid not null references auth.users on delete cascade,
  week_key text not null,
  cell     text not null,
  recipe   text not null,
  variants text[] not null default '{}',
  primary key (user_id, week_key, cell)
);

-- own rows only: a signed-in user reads and writes only the rows with their user_id
alter table profile enable row level security;
alter table plan_edit enable row level security;
drop policy if exists "own rows" on profile;
create policy "own rows" on profile for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own rows" on plan_edit;
create policy "own rows" on plan_edit for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- explicit grants (newer Supabase projects no longer expose new tables to the Data API by default)
grant usage on schema public to anon, authenticated;
grant select on cuisine, ingredient, recipe, recipe_ingredient, step, variant, recipe_macro, text_i18n, meta to anon, authenticated;
grant select, insert, update, delete on profile, plan_edit to authenticated;
