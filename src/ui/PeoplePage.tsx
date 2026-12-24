/**
 * Who can use the panel. Each role manages only the roles below it: a moderator adds and
 * removes editors, an admin also moderators, the owner also admins. The database enforces
 * that (portfolio_set_role), so the choices here only hide what would be refused.
 */
import { useCallback, useEffect, useState } from 'react';
import { loadRequests, setRole, type AccessRequest, type Member } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useNews } from '../news.ts';
import { readPeople, usePeople } from '../people.ts';
import { useConfirm } from './Confirm.tsx';
import { ROLE_LABEL, ROLES, type Role } from '../content/paths.ts';
import { Person } from './Person.tsx';
import { Popover } from './Popover.tsx';
import { PersonColors } from './Swatches.tsx';

const RANK: Record<Role, number> = { owner: 4, admin: 3, moderator: 2, editor: 1 };

export function PeoplePage() {
  const [confirmDialog, confirm] = useConfirm();
  const { role: mine, session } = useAuth();
  const members = usePeople();
  const [coloring, setColoring] = useState<{ member: string; anchor: DOMRect } | null>(null);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [, nextRequests] = await Promise.all([readPeople(), loadRequests()]);
      setRequests(nextRequests);
      setError(null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useNews('people', load);

  const closeColors = useCallback(() => setColoring(null), []);
  const colored = members.find((member) => member.userId === coloring?.member);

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
        <p>You're {ROLE_LABEL[mine].toLowerCase()}. You can manage {below.map((role) => `${ROLE_LABEL[role].toLowerCase()}s`).join(', ') || 'nobody'}.</p>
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
                      Make {ROLE_LABEL[role].toLowerCase()}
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
            const isMe = member.userId === session?.user.id;
            const manageable = RANK[member.role] < RANK[mine] && !isMe;
            return (
              <li key={member.userId}>
                <span className="person">
                  <Person user={member.userId} />
                  <ColorDot member={member} canChange={manageable || isMe} onOpen={(anchor) => setColoring({ member: member.userId, anchor })} />
                  <strong>{member.displayName || member.email}</strong> <small>{member.email}</small>
                </span>
                {manageable ? (
                  <span className="row">
                    <select value={member.role} onChange={(event) => change(member.userId, event.target.value as Role)}>
                      {below.map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABEL[role]}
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
                  <span className="role-badge">{ROLE_LABEL[member.role]}</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {colored && (
        <Popover title={`${colored.displayName || colored.email}'s color`} anchor={coloring!.anchor} onClose={closeColors}>
          <PersonColors member={colored} people={members} />
        </Popover>
      )}
    </div>
  );
}

/** Someone's color, which opens the others when it can be changed. */
function ColorDot({ member, canChange, onOpen }: { member: Member; canChange: boolean; onOpen: (anchor: DOMRect) => void }) {
  if (!canChange) return <span className="person-color" style={{ background: member.color }} />;
  return <button type="button" className="person-color" style={{ background: member.color }} title="Change this color" aria-label={`Change ${member.displayName || member.email}'s color`} onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())} />;
}
