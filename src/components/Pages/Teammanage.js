import React, { useContext, useEffect, useRef, useState } from 'react';
import { Container, Form, Button, Row, Col, Spinner } from 'react-bootstrap/';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { child, onValue, update } from 'firebase/database';
import { AuthUserContext, withAuthorization } from '../session';
import { withFirebase } from '../Firebase';
import { useTeamLogo } from '../constants/teamDirectory';
import { restrictedProfile } from '../utils/playerPrivacy';
import { publicProfile } from '../utils/publicStandings';

const noAccess = 'We could not verify your team access. Refresh the page or contact field staff.';
const invalidTeam = /[.#$[\]/\p{C}]/u;

function validRoster(rows) {
    return rows == null || rows === '' || (Array.isArray(rows) && rows.every(row =>
        Array.isArray(row) && typeof row[0] === 'string' && typeof row[1] === 'string' && row[1]));
}

// Only the captain of this field team needs the private membership and request lists.
// A regular teammate can leave using the existing callable and their own account.
function TeamWorkspace({ firebase, user, teamId }) {
    const { uid } = user;
    const [access, setAccess] = useState({ status: 'loading' });
    const [memberId, setMemberId] = useState('');
    const [requestId, setRequestId] = useState('');
    const [description, setDescription] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');
    const { logo, clearLogo } = useTeamLogo(firebase, { id: teamId, source: 'field' });
    const navigate = useNavigate();
    const current = useRef(null);

    useEffect(() => {
        let active = true;
        let stopPrivate;
        const ref = firebase.team(teamId);
        const signedIn = () => active && firebase.auth.currentUser?.uid === uid;
        function reset(status) {
            current.current = null;
            stopPrivate?.();
            stopPrivate = undefined;
            setAccess({ status });
            setDescription('');
            setMemberId('');
            setRequestId('');
            setConfirmed(false);
            setNotice('');
            setSaving(false);
        }
        function denied() {
            if (active) reset('unavailable');
        }
        const stopAuth = firebase.auth.onAuthStateChanged(actor => {
            if (actor?.uid !== uid) denied();
        });
        const stopLeader = onValue(child(ref, 'leader'), snapshot => {
            const leader = snapshot.val();
            if (!signedIn() || typeof leader !== 'string' || !leader) return denied();
            if (leader !== uid) {
                reset('member');
                current.current = { status: 'member' };
                return;
            }
            reset('loading');
            const session = { status: 'captain' };
            current.current = session;
            stopPrivate = onValue(ref, teamSnapshot => {
                if (!active || current.current !== session) return;
                const team = teamSnapshot.val();
                if (!signedIn() || team?.leader !== uid || !validRoster(team.members) || !validRoster(team.requests)) {
                    denied();
                    return;
                }
                session.team = team;
                setAccess({ status: 'captain', team });
                setDescription(typeof team.description === 'string' ? team.description : '');
                setMemberId('');
                setRequestId('');
                setConfirmed(false);
            }, () => { if (current.current === session) denied(); });
        }, denied);
        return () => {
            active = false;
            current.current = null;
            stopPrivate?.();
            stopLeader();
            stopAuth();
        };
    }, [firebase, uid, teamId]);

    if (access.status === 'loading') return <Spinner role="status" aria-label="Loading team" animation="border" />;
    if (access.status === 'unavailable' || firebase.auth.currentUser?.uid !== uid) return <p role="alert">{noAccess}</p>;

    const { team } = access;
    const members = team?.members || [];
    const requests = team?.requests || [];
    const memberIndex = members.findIndex(row => row[1] === memberId);
    const requestIndex = requests.findIndex(row => row[1] === requestId);

    async function change(action, message, leave = false) {
        const session = current.current;
        const valid = () => session && current.current === session && firebase.auth.currentUser?.uid === uid;
        if (saving || !valid() || session.status !== access.status || session.team !== team) return;
        setSaving(true);
        setNotice('');
        try {
            await action(() => valid() && session.team === team);
            if (!valid()) return;
            if (leave) navigate('/teams');
            else setNotice(message);
        } catch {
            if (valid()) setNotice('The change could not be confirmed. Check your team before trying again.');
        } finally {
            if (valid()) setSaving(false);
        }
    }

    async function call(operation, body) {
        const result = await operation(body);
        if (result?.data?.message !== 'Complete') throw new Error('Unconfirmed change');
    }

    function promote() {
        if (memberIndex < 0) return;
        change(async stillCurrent => {
            // Never copy the outgoing captain's registered name into a roster.
            const profile = await publicProfile(uid).catch(() => null);
            if (!stillCurrent()) throw new Error('Team changed');
            const next = members.filter((_, index) => index !== memberIndex);
            next.push([profile?.publicAlias || 'USAW player', uid]);
            await update(firebase.team(teamId), { members: next, leader: memberId });
        }, 'Promotion successful.', true);
    }

    return <Container>
        <h2 className="page-header">Manage Team</h2>
        {logo && <div className="team-single-img"><img className="team-icon-individual" src={logo} alt="" onError={clearLogo} /></div>}
        {team && <Row className="justify-content-row">
            <Col md={7}>
                <section className="team-manage-text">
                    <Form.Group controlId="member-select">
                        <Form.Label>Team Members</Form.Label>
                        <Form.Control as="select" value={memberId} disabled={saving} onChange={e => setMemberId(e.target.value)}>
                            <option value="">Select a member</option>
                            {members.map(([label, id], index) => <option key={id} value={id}>{label || 'Member ' + (index + 1)}</option>)}
                        </Form.Control>
                    </Form.Group>
                    <Button className="team-manage-button" variant="success" disabled={saving || memberIndex < 0}
                        onClick={promote}>Promote to leader</Button>
                    <Button className="team-manage-button-2" variant="danger" disabled={saving || memberIndex < 0}
                        onClick={() => change(() => call(firebase.kickMember(), {
                            teamname: user.team, user: memberId, member_index: String(memberIndex), team,
                        }), 'Kick was successful.')}>Kick</Button>
                </section>
                <section className="team-manage-text">
                    <Form.Group controlId="request-select">
                        <Form.Label>Players wanting to join</Form.Label>
                        <Form.Control as="select" value={requestId} disabled={saving} onChange={e => setRequestId(e.target.value)}>
                            <option value="">Select a request</option>
                            {requests.map(([label, id], index) => <option key={id} value={id}>{label || 'Request ' + (index + 1)}</option>)}
                        </Form.Control>
                    </Form.Group>
                    <Button className="team-manage-button" variant="success" disabled={saving || requestIndex < 0}
                        onClick={() => change(() => call(firebase.acceptRequest(), {
                            user: requestId, teamname: teamId, new_member: [requests[requestIndex][0], requestId],
                            member_index: String(requestIndex), team,
                        }), 'Request accepted.')}>Accept Request</Button>
                    <Button className="team-manage-button-2" variant="danger" disabled={saving || requestIndex < 0}
                        onClick={() => change(() => update(firebase.team(teamId), {
                            requests: requests.filter((_, index) => index !== requestIndex),
                        }), 'Request declined.')}>Decline Request</Button>
                </section>
                <section className="team-manage-text">
                    <Form.Group controlId="team-description">
                        <Form.Label>Team description</Form.Label>
                        <Form.Control as="textarea" rows="8" value={description} maxLength={400}
                            disabled={saving} onChange={event => setDescription(event.target.value)} />
                    </Form.Group>
                    <Button className="team-manage-button" variant="success" disabled={saving || description.length > 400}
                        onClick={() => change(() => update(firebase.team(teamId), { description }), 'Description updated.')}>Update</Button>
                </section>
                {members.length ? <p>Remove all members before disbanding the team.</p> : <>
                    <Form.Check id="confirm-disband" type="checkbox" checked={confirmed}
                        onChange={e => setConfirmed(e.target.checked)} label="I confirm I want to disband this team." />
                    <Button variant="danger" disabled={!confirmed || saving}
                        onClick={() => change(() => call(firebase.disbandTeam(), { team: user.team, user }), '', true)}>Disband team</Button>
                </>}
            </Col>
        </Row>}
        <Row className="justify-content-row">
            <Button className="team-manage-button-2" variant="danger" disabled={saving}
                onClick={() => change(() => call(firebase.quitTeam(), { user }), '', true)}>Quit Team</Button>
        </Row>
        {saving && <Spinner role="status" aria-label="Saving team" animation="border" />}
        {notice && <p role="status" className="status-text-teammanage">{notice}</p>}
    </Container>;
}

function TeamManage({ firebase }) {
    const user = useContext(AuthUserContext);
    const teamId = typeof user?.team === 'string' ? user.team.trim().toLowerCase() : '';
    if (!user?.uid || user.uid !== firebase.auth.currentUser?.uid || restrictedProfile(user)) return null;
    return <div className="background-static-all team-form-page">
        <Helmet><title>US Airsoft Field | Manage Team</title></Helmet>
        {!teamId ? <p>You do not have a team to manage at this time.</p>
            : invalidTeam.test(teamId) || teamId.length > 120 ? <p role="alert">{noAccess}</p>
            : <TeamWorkspace key={JSON.stringify([user.uid, teamId])} firebase={firebase} user={user} teamId={teamId} />}
        <Link className="team-detail__back" to="/teams">Team directory</Link>
    </div>;
}

export default withFirebase(withAuthorization(Boolean)(TeamManage));
