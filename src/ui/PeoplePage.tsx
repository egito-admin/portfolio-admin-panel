/**
 * Who can use the panel. Each role manages only the roles below it: a moderator adds and
 * removes editors, an admin also moderators, the owner also admins. The database enforces
 * that (portfolio_set_role), so the choices here only hide what would be refused.
 */
import { useCallback, useEffect, useState } from 'react';
import { loadMembers, loadRequests, setRole, type AccessRequest, type Member } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useConfirm } from './Confirm.tsx';
import { ROLES, type Role } from '../content/paths.ts';

const RANK: Record<Role, number> = { owner: 4, admin: 3, moderator: 2, editor: 1 };
const LABEL: Record<Role, string> = { owner: 'Owner', admin: 'Admin', moderator: 'Moderator', editor: 'Editor' };

export function PeoplePage() {
  const [confirmDialog, confirm] = useConfirm();
  const { role: mine, session } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [nextMembers, nextRequests] = await Promise.all([loadMembers(), loadRequests()]);
      setMembers(nextMembers);
      setRequests(nextRequests);
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!mine) return null;
  const below = ROLES.filter((role) => RANK[role] < RANK[mine]);
  const change = async (userId: string, role: Role | null) => {
    try {
      await setRole(userId, role);
      await load();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  return (
    <div className="page">
      {confirmDialog}
      <div className="page-head">
        <h1>People</h1>
        <p>You're {LABEL[mine].toLowerCase()}. You can manage {below.map((role) => `${LABEL[role].toLowerCase()}s`).join(', ') || 'nobody'}.</p>
      </div>
      {error && <p className="error">{error}</p>}

      {requests.length > 0 && (
        <section className="panel">
          <h2>Asking for access</h2>
          <ul className="plain-list">
            {requests.map((request) => (
              <li key={request.userId}>
                <span>
                  <strong>{request.displayName || request.email}</strong> <small>{request.email}</small>
                </span>
                <span className="row">
                  {below.map((role) => (
                    <button key={role} type="button" onClick={() => change(request.userId, role)}>
                      Make {LABEL[role].toLowerCase()}
                    </button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2>Members</h2>
        <ul className="plain-list">
          {members.map((member) => {
            const manageable = RANK[member.role] < RANK[mine] && member.userId !== session?.user.id;
            return (
              <li key={member.userId}>
                <span>
                  <strong>{member.displayName || member.email}</strong> <small>{member.email}</small>
                </span>
                {manageable ? (
                  <span className="row">
                    <select value={member.role} onChange={(event) => change(member.userId, event.target.value as Role)}>
                      {below.map((role) => (
                        <option key={role} value={role}>
                          {LABEL[role]}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="danger" onClick={async () => {
                        const yes = await confirm({ title: `Remove ${member.displayName || member.email}'s access?`, body: <p>They can still sign in, but they won't see the panel until someone gives them a role again.</p>, action: 'Remove access' });
                        if (yes) change(member.userId, null);
                      }}>
                      Remove
                    </button>
                  </span>
                ) : (
                  <span className="role-badge">{LABEL[member.role]}</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
