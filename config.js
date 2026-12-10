/* Hawke server settings.
 *
 * Fill these in from your Supabase project:
 *   Dashboard → Project Settings → API (or "Data API")
 *     - Project URL           → supabaseUrl
 *     - Publishable key (or legacy anon key) → supabaseAnonKey
 *
 * The anon key is designed to be public (it is shipped to every browser).
 * What each user can see is enforced by the database rules in supabase/schema.sql.
 * NEVER put the "service_role" / secret key here.
 */
window.HAWKE_CONFIG = {
  supabaseUrl: 'https://htecfvwccbmzqvrpoqyb.supabase.co',
  supabaseAnonKey: 'sb_publishable_i8wJ0CUNxZeDZi9gBngbUA_3wXsO8Ks',

  // Supabase sign-in needs an email address, so Hawke turns each username into
  // "<username>@<usernameDomain>". No email is ever sent to it, as long as
  // "Confirm email" is turned off in Supabase (see README).
  usernameDomain: 'pilots.hawke.app',
};
