alter table public.user_profiles
  add column if not exists country_of_birth text,
  add column if not exists education_level text,
  add column if not exists has_valid_passport boolean not null default false,
  add column if not exists onboarding_completed_at timestamptz;

alter table public.user_profiles
  add constraint user_profiles_country_of_birth_length
    check (country_of_birth is null or char_length(country_of_birth) between 2 and 120),
  add constraint user_profiles_education_level_length
    check (education_level is null or char_length(education_level) between 2 and 120);

comment on column public.user_profiles.country_of_birth is 'Country of birth selected during DV Navigator onboarding; not an eligibility determination.';
comment on column public.user_profiles.education_level is 'Highest completed education or work-experience route selected during onboarding.';
comment on column public.user_profiles.has_valid_passport is 'User self-reported whether they currently have a valid, unexpired passport; not passport data.';
comment on column public.user_profiles.onboarding_completed_at is 'Timestamp when the user completed the DV Navigator onboarding flow.';
