/* Hawke server API — the only file that talks to Supabase.
 * Exposes window.HawkeApi.create(config) → api object used by app.js.
 */
(() => {
  'use strict';

  const PAGE = 1000;

  function friendlyError(err) {
    const msg = (err && (err.message || err.error_description || err.msg)) || String(err || 'Unknown error');
    if (/invalid login credentials/i.test(msg)) return 'Wrong username or password.';
    if (/already registered|already exists|user_already_exists/i.test(msg)) return 'That username is already taken.';
    if (/database error saving new user/i.test(msg)) return 'That username is not allowed or already taken.';
    if (/email not confirmed/i.test(msg)) return 'This account is waiting for email confirmation. Ask your admin to turn off "Confirm email" in Supabase.';
    if (/failed to fetch|network|load failed/i.test(msg)) return 'Could not reach the server. Check your connection.';
    if (/should be different from the old/i.test(msg)) return 'The new password must be different from your current one.';
    if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a minute and try again.';
    if (/row-level security|permission denied|42501/i.test(msg)) return 'You don\'t have permission to do that. Your account may not be approved yet.';
    return msg;
  }

  function create(config) {
    const configured = !!(config && config.supabaseUrl && config.supabaseAnonKey && window.supabase);
    if (!configured) return { configured: false };

    const sb = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'hawke.auth' },
    });
    const domain = config.usernameDomain || 'pilots.hawke.app';
    const toEmail = (username) => `${username.trim().toLowerCase()}@${domain}`;

    const check = ({ data, error }) => {
      if (error) throw new Error(friendlyError(error));
      return data;
    };

    return {
      configured: true,
      friendlyError,

      async getSession() {
        const { data } = await sb.auth.getSession();
        const s = data && data.session;
        return s ? { userId: s.user.id } : null;
      },

      onAuthChange(cb) {
        sb.auth.onAuthStateChange((event, session) => cb(event, session ? { userId: session.user.id } : null));
      },

      async signIn(username, password) {
        const data = check(await sb.auth.signInWithPassword({ email: toEmail(username), password }));
        return { userId: data.user.id };
      },

      async signUp(username, password, name) {
        const data = check(await sb.auth.signUp({
          email: toEmail(username),
          password,
          options: { data: { username: username.trim().toLowerCase(), name: name || '' } },
        }));
        // With "Confirm email" turned on in Supabase there is no session yet.
        return { userId: data.user && data.user.id, hasSession: !!data.session };
      },

      async signOut() {
        await sb.auth.signOut({ scope: 'local' });
      },

      // Checks the current password first, then sets the new one.
      async changePassword(currentPassword, newPassword) {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error('Not signed in');
        const { error: authErr } = await sb.auth.signInWithPassword({ email: session.user.email, password: currentPassword });
        if (authErr) throw new Error(/invalid login credentials/i.test(authErr.message) ? 'Your current password is wrong.' : friendlyError(authErr));
        check(await sb.auth.updateUser({ password: newPassword }));
      },

      async getProfile() {
        const { data: { user } } = await sb.auth.getUser();
        if (!user) throw new Error('Not signed in');
        return check(await sb.from('profiles').select('id, username, role, status, pilot').eq('id', user.id).single());
      },

      async savePilot(pilot) {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error('Not signed in');
        check(await sb.from('profiles').update({ pilot }).eq('id', session.user.id));
      },

      // rows: [{ id, data, deleted, client_updated_at }]
      async push(table, rows) {
        for (let i = 0; i < rows.length; i += 200) {
          check(await sb.from(table).upsert(rows.slice(i, i + 200), { onConflict: 'id' }));
        }
      },

      // Returns this user's rows changed after `since` (ISO string or null), oldest first.
      async pull(table, since) {
        const { data: { session } } = await sb.auth.getSession();
        if (!session) throw new Error('Not signed in');
        const out = [];
        for (let from = 0; ; from += PAGE) {
          let q = sb.from(table).select('id, data, deleted, client_updated_at, synced_at')
            .eq('user_id', session.user.id)
            .order('synced_at', { ascending: true })
            .range(from, from + PAGE - 1);
          if (since) q = q.gt('synced_at', since);
          const rows = check(await q);
          out.push(...rows);
          if (rows.length < PAGE) break;
        }
        return out;
      },

      admin: {
        async listUsers() {
          return check(await sb.rpc('admin_user_stats'));
        },
        async setPassword(id, newPassword) {
          check(await sb.rpc('admin_set_password', { target: id, new_password: newPassword }));
        },
        async setUser(id, patch) {
          check(await sb.from('profiles').update(patch).eq('id', id));
        },
        async userData(id) {
          const all = async (table) => {
            const out = [];
            for (let from = 0; ; from += PAGE) {
              const rows = check(await sb.from(table).select('id, data').eq('user_id', id).eq('deleted', false)
                .order('id').range(from, from + PAGE - 1));
              out.push(...rows);
              if (rows.length < PAGE) break;
            }
            return out.map((r) => ({ ...r.data, id: r.id }));
          };
          const [drones, flights] = await Promise.all([all('drones'), all('flights')]);
          return { drones, flights };
        },
      },
    };
  }

  window.HawkeApi = { create, friendlyError };
})();
