import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { child, get, onValue } from 'firebase/database';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import Refresh from '@mui/icons-material/Refresh';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import LatePartyGear from './LatePartyGear';
import { v4 as uuid } from 'uuid';
import PackageHandoff, { PackageLabel, reservePackage } from './PackageHandoff';
import { standardItems } from './StandardPackage';
import { sameVisit as visitMatches, sameRequest, waitingTarget, confirmWaitingRemoval, removeWaitingRental } from './WaitingRental';
import { releasedPlayerForm } from './utils/latePartyRental';
import { hostedRentalsEnabled } from './rentalCardProvider';
import { isCardCleanupStarted } from './utils/rentalHold';
import RentalPickupChoice from './RentalPickupChoice';
import BirthdayHoldBoard from './BirthdayHoldBoard';
import { ArmoryPlayer } from './ArmoryPlayer';
import { armoryFieldDay, armoryQueries, armoryQueue, mergeAdmissionPages } from './utils/armoryQueue';
import { ReturnedListControls, useReturnMarkers } from './ReturnedListControls';
import { matchesArmorySearch, returnMarkers } from './utils/returnedBoard';
import { playerRentalMatch } from './utils/checkInRenter';
import { rentalDraftProblem } from './utils/rentalActivation';
import { issueRentalGear } from './utils/rentalGear';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { checkInRentalLink, groupRentalLink } from '../../constants/groupRentalLink';
import './RentalPickupQueue.css';

const stages = [['waiting', 'Waiting'], ['out','Picked up'], ['returned','Returned'], ['arrival','Awaiting check-in'], ['desk','Desk review'], ['scheduled','Other field days']];
function openPartyFor(forms, arrival) {
    if (!arrival.groupId || !arrival.groupEntryId) return undefined;
    return forms.find(form => !form.returned && form.checkInGroup?.id === arrival.groupId &&
        form.checkInGroup.date === arrival.date);
}

export default function RentalPickupQueue({ firebase, uid, isAdmin, rentalForms, rentalOptions, birthdayHolds, holdsPending, holdsError, availabilityTime, catalogPending, initialFormKey, initialInstance, onClearFocus }) {
    const [desk, setDesk] = useState(null);
    const [archived, setArchived] = useState([]);
    const [archiveError, setArchiveError] = useState('');
    const [archivedDay, setArchivedDay] = useState(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [actionError, setActionError] = useState('');
    const [assignment, setAssignment] = useState(null);
    const [stage, setStage] = useState('waiting');
    const [historyDay, setHistoryDay] = useState(null);
    const [query, setQuery] = useState('');
    const [revision, setRevision] = useState(0);
    const [archiveRetry, setArchiveRetry] = useState(0);
    const inFlight = useRef(new Set());
    const [removing, setRemoving] = useState('');
    const latestForms = useRef(rentalForms);
    latestForms.current = rentalForms;
    const backPath = isAdmin ? '/admin/rentalform' : '/dashboard/rentalform';
    const date = desk?.date || armoryFieldDay();
    const routes = armoryQueries(rentalForms, date).join('\n');
    const readDesk = useCallback(async signal => mergeAdmissionPages(await Promise.all(routes.split('\n').map(path =>
        requestStaffFieldTool(firebase, uid, path, {signal})))), [routes,firebase,uid]);
    useEffect(() => {
        const controller = new AbortController();
        let reading = false;
        async function refresh() {
            if (reading || inFlight.current.size) return;
            reading = true;
            try {
                const next = await readDesk(controller.signal);
                if (!controller.signal.aborted && !inFlight.current.size) { setDesk(next); setError(''); }
            } catch (failure) {
                if (!controller.signal.aborted) setError(failure.message || 'Could not refresh the armory.');
            } finally { reading = false; }
        }
        refresh();
        const tick = setInterval(() => { if (!document.hidden) refresh(); },15000);
        return () => { clearInterval(tick); controller.abort(); };
    }, [firebase,readDesk,revision]);

    // Keep an in-flight action alive across a live form update while still ending it when the staff account changes.
    const actor = useRef(null);
    useEffect(() => {
        const controller = new AbortController(); actor.current = controller;
        return () => controller.abort();
    }, [uid,firebase]);

    useEffect(() => {
        setArchived([]); setArchiveError(''); setArchivedDay(null);
        if (!date || typeof firebase.rentals !== 'function') return;
        const cache = new Map();
        let generation = 0;
        let unsubscribe;
        const failed = () => setArchiveError('Closed return receipts could not be loaded. Refresh pickups to retry.');
        try {
            const root = firebase.rentals();
            unsubscribe = onValue(child(root,'closedGearByDay/'+date), async snapshot => {
                const cycle = ++generation;
                try {
                    const indexed = Object.entries(snapshot.val() || {});
                    const matches = [];
                    for (let i=0; i<indexed.length && cycle===generation; i+=12) {
                        const batch = await Promise.all(indexed.slice(i,i+12).map(async ([id,key])=>{
                            if (!cache.has(id)) {
                                const receipt=(await get(child(root,'closedGear/'+id))).val();
                                if (receipt && (receipt.receiptId || receipt.createRequestId)===id && String(receipt.formKey)===String(key)) {
                                    cache.set(id,{...receipt,key});
                                }
                            }
                            return cache.get(id);
                        }));
                        matches.push(...batch.filter(Boolean));
                    }
                    if (cycle===generation) {setArchived(matches);setArchiveError('');setArchivedDay(date);}
                } catch { if (cycle===generation) failed(); }
            },failed);
        } catch { failed(); }
        return () => {generation++;unsubscribe?.();};
    }, [firebase,date,uid,archiveRetry]);

    const packageOptions = standardItems(rentalOptions);
    const queue = useMemo(() => armoryQueue(rentalForms,desk,archived),[rentalForms,desk,archived]);
    async function remove(target) {
        if (inFlight.current.size || !confirmWaitingRemoval(target)) return;
        const signal = actor.current.signal;
        inFlight.current.add('remove');
        setRemoving(target.name);
        setActionError(''); setNotice('');
        try {
            await removeWaitingRental(target,{firebase,uid,signal,readDesk,currentForms:()=>latestForms.current});
            if (signal.aborted) return;
            if (target.pending) setDesk(previous => previous && ({...previous,
                players:previous.players.filter(row=>!sameRequest(row,target.pending))}));
            setNotice(target.name + ' removed from Waiting.' +
                (target.units.length ? ' Unissued gear released. Rental form kept.' : '') +
                (target.admission ? ' Check-in unchanged.' : ''));
        } catch (failure) {
            if (!signal.aborted) setActionError(failure.message || 'Could not remove this rental. Refresh Waiting.');
        } finally {
            inFlight.current.delete('remove');
            if (!signal.aborted) { setRemoving(''); setRevision(value=>value+1); }
        }
    }
    function removeButton(row, card) {
        const target = waitingTarget(rentalForms,row,card);
        if (!target) return null;
        return <button type="button" className="btn btn-outline-danger armory-remove"
            aria-label={'Remove ' + target.name + ' from Waiting'}
            disabled={!desk || Boolean(error || removing || (target.form && (holdsPending || holdsError)))}
            onClick={()=>remove(target)}>
            {removing === target.name ? 'Removing…' : 'Remove from Waiting'}
        </button>;
    }
    async function sync(card, admission, signal) {
        const {form} = card;
        const {playerId, date, checkedInAt} = admission;
        const result = await requestStaffFieldTool(firebase, uid, '/api/rental-pickups', { method:'POST', signal,
            body:{action:'handOut', playerId, date, checkedInAt, formKey:String(form.key), ...(form.createRequestId && {createRequestId:form.createRequestId})} });
        if (!visitMatches(result, admission) || !result.handedOutAt) throw new Error('Pickup is saved. Refresh to confirm check-in.');
        return result;
    }
    async function quickPickup(player, details) {
        if (inFlight.current.has('remove')) return;
        const key = 'assign:' + player.playerId;
        if (inFlight.current.has(key)) return;
        inFlight.current.add(key);
        const signal = actor.current.signal;
        setActionError(''); setNotice('');
        const recheck = async () => {
            const fresh = await readDesk(signal);
            const row = fresh.players.find(candidate => visitMatches(candidate,player));
            if (fresh.date !== player.date || !row || row.rentalPackage !== 'standard' || row.groupId ||
                row.groupEntryId || row.displayName !== player.displayName ||
                fresh.issued.some(receipt => visitMatches(receipt,player))) {
                throw new Error('This package request changed. Refresh pickups before handing out equipment.');
            }
        };
        try {
            const card = await reservePackage({...details, firebase,uid,player,recheck,signal});
            if (signal.aborted) return;
            const numbers = Object.fromEntries(card.person.rows.map((row,i)=>[row.unitKey,details.numbers[i]]));
            await perform(card,numbers,uuid(),true);
        } catch (failure) {
            if (!signal.aborted) {
                setActionError(failure.message || 'Check the rental before trying again.');
                setRevision(value=>value+1);
            }
            throw failure;
        } finally {
            inFlight.current.delete(key);
        }
    }
    async function perform(card, numbers, operationId, requirePackage = false) {
        if (inFlight.current.has('remove')) throw new Error('Finish the removal before issuing gear.');
        if (inFlight.current.has(card.key)) return;
        inFlight.current.add(card.key);
        const signal = actor.current.signal;
        setNotice(''); setError(''); setActionError('');
        let physicalSaved = card.pickedUp;
        try {
            let admission = card.admission;
            const renter = card.form.participants?.[card.person.personKey];
            const couldMatchMember = renter?.isMember && !renter.isDigital;
            let currentDesk;
            if (card.checkInRequired || admission || couldMatchMember) {
                currentDesk = await readDesk(signal);
                if (signal.aborted) return;
                const possible = armoryQueue(card.archived ? [] : [card.form], currentDesk, card.archived ? [card.form] : [])
                    .cards.find(item => item.key === card.key);
                if (!physicalSaved && card.pending && !sameRequest(card.pending,possible?.pending)) {
                    throw new Error('The waiting request changed. Refresh pickups before issuing equipment.');
                }
                if (requirePackage && (possible?.pending?.rentalPackage !== 'standard' ||
                    possible.pending.groupId || possible.pending.groupEntryId || possible.pending.displayName !== card.name)) {
                    throw new Error('Package request changed. Review the saved reservation before handout.');
                }
                if (admission && !visitMatches(possible?.admission,admission)) {
                    throw new Error('This player’s signed check-in changed. Refresh the armory.');
                }
                if (card.checkInRequired && !possible?.admission) throw new Error('The player must check in before picking up gear.');
                if (!possible) throw new Error('This pickup changed. Review the current rental form.');
                admission = possible.admission;
            }
            if (admission) {
                const receipt = currentDesk.issued.find(row => visitMatches(row,admission));
                if (receipt && (String(receipt.formKey) !== String(card.form.key) ||
                    (receipt.createRequestId && receipt.createRequestId !== card.form.createRequestId))) {
                    throw new Error('This check-in already has a pickup on a different rental form.');
                }
                if (!receipt && !currentDesk.players.some(row => visitMatches(row,admission))) {
                    const {playerId, date, checkedInAt} = admission;
                    const result = await requestStaffFieldTool(firebase,uid,'/api/rental-pickups',{method:'POST',signal,
                        body:{action:'setChoice',playerId,date,checkedInAt,needsGear:true}});
                    if (!visitMatches(result,admission) || !result.needsGear) throw new Error('Refresh to confirm the player’s gear choice.');
                }
            }
            if (!physicalSaved) {
                await issueRentalGear(firebase, card.form, card.person.personKey, numbers, operationId, admission || undefined, birthdayHolds);
                physicalSaved = true;
            }
            if (signal.aborted) return;
            if (admission) {
                await sync(card, admission, signal);
                if (signal.aborted) return;
            }
            setNotice(card.name + ' has their gear.' + (admission ? ' Send them to the barracks for briefing.' : ' Manage swaps and returns under Picked up.'));
        } catch (failure) {
            if (!signal.aborted) {
                const message = physicalSaved ?
                    'Gear pickup is saved. Check-in still needs confirmation. Use Update check-in under Picked up or Returned. ' + (failure.message || '') :
                    failure.message || 'Could not save this pickup.';
                setActionError(message);
                throw new Error(message);
            }
        } finally {
            inFlight.current.delete(card.key);
            if (!signal.aborted) setRevision(value=>value+1);
        }
    }

    const focus = initialFormKey !== undefined && initialFormKey !== null;
    const matchesFocus = form => String(form.key) === String(initialFormKey) &&
        (!initialInstance || form.createRequestId === initialInstance);
    const terms = query.trim().toLowerCase();
    const returns = useMemo(() => queue.cards.filter(card => card.stage === 'returned')
        .map(card => ({card, markers:returnMarkers(card, date)})), [queue, date]);
    const hasUndated = returns.some(entry => entry.markers.some(key => key.startsWith('undated/')));
    const cleared = useReturnMarkers(firebase, uid, date, hasUndated, archiveRetry);
    const clearedCards = new Set(returns.filter(({markers}) => markers.length &&
        markers.every(key => cleared?.markers.has(key))).map(({card}) => card));
    const history = historyDay === date;
    const searching = Boolean(terms) && !history;
    const visible = queue.cards.filter(card =>
        (focus ? matchesFocus(card.form) : (searching || card.stage === stage) &&
            (card.stage !== 'returned' || history === clearedCards.has(card))) && matchesArmorySearch(card, terms));
    // Incomplete forms have no pickup card yet. Point staff to the actual
    // blocker instead of making a second booking or bypassing activation.
    const drafts = (focus || searching) ? rentalForms.filter(form =>
        !form.returned && !form.complete && (!focus || matchesFocus(form)) &&
        (!terms || [form.name, form.checkInGroup?.name, form.transaction,
            ...Object.values(form.participants || {}).map(player => player?.name)]
            .some(value => String(value || '').toLowerCase().includes(terms)))) : [];
    const clearable = returns.filter(({card, markers}) => markers.length && !clearedCards.has(card) && matchesArmorySearch(card, terms));
    const focusedParty = focus && rentalForms.find(form => form.complete && !form.returned && matchesFocus(form));
    const unassigned = (focus || stage === 'waiting' || searching) ? queue.unassigned.filter(row =>
        (!focus || (focusedParty && (openPartyFor(rentalForms, row) || releasedPlayerForm(rentalForms,row)) === focusedParty)) &&
        !desk.issued.some(receipt => visitMatches(receipt, row)) &&
        (!terms || [row.displayName,row.groupName].join(' ').toLowerCase().includes(terms)) &&
        !drafts.some(form => playerRentalMatch(form, row))) : [];
    const counts = Object.fromEntries(stages.map(([key]) => [key, queue.cards.filter(card => card.stage === key && !clearedCards.has(card)).length +
        (key === 'waiting' ? queue.unassigned.length : 0)]));
    const onlyResult = visible.length + unassigned.length + drafts.length === 1;
    return <section className="rental-pickup" aria-label="Rental pickup queue">
        <header className="rental-pickup__header">
            <label className="armory-filter">{focus ? 'Find a player in this rental' : history ? 'Search cleared returns' : 'Find a rental'}
                <input className="form-control" type="search" autoComplete="off" value={query} placeholder="Player, party, receipt or item #"
                    onChange={event=>setQuery(event.target.value)} />
            </label>
            {focus ? <button type="button" className="btn btn-outline-primary"
                onClick={() => {setQuery(''); onClearFocus();}}>Show all rentals</button> :
                terms && <button type="button" className="btn btn-outline-primary" onClick={() => setQuery('')}>Clear search</button>}
            <button type="button" className="btn btn-outline-primary" aria-label="Refresh pickups" onClick={() => {setRevision(value=>value+1);if (archiveError || cleared?.error) setArchiveRetry(value=>value+1);}}><Refresh fontSize="small" aria-hidden="true" /> <span className="armory-refresh-label">Refresh</span></button>
        </header>
        {(actionError || error) && <p className="rental-pickup__message" data-tone="attention" role="alert"><WarningAmberOutlined aria-hidden="true" />{actionError || error}</p>}
        {archiveError && (searching || focus || stage === 'returned') && <p role="alert" className="rental-pickup__message" data-tone="attention">{archiveError}</p>}
        {cleared?.error && (searching || stage === 'returned') && <p role="alert" className="rental-pickup__message" data-tone="attention">{cleared.error}</p>}
        {notice && <p className="rental-pickup__message" data-tone="ready" role="status"><CheckCircleOutline aria-hidden="true" />{notice}</p>}
        {!focus && !searching && <div className="armory-stages" role="group" aria-label="Rental status">{stages.filter(([key]) => ['waiting','out','returned'].includes(key) || counts[key] || stage === key).map(([key,label])=>
            <button type="button" aria-pressed={key === stage} className="btn btn-outline-primary" key={key}
                onClick={()=>{setStage(key);setQuery('');setHistoryDay(null);}}>{label} <span>{counts[key]}</span></button>)}</div>}
        {!focus && stage === 'returned' && <ReturnedListControls key={JSON.stringify([date, uid])} firebase={firebase} day={date}
            clearable={clearable} enabled={Boolean(cleared?.ready && desk && !error)} filtered={Boolean(terms)}
            clearedCount={clearedCards.size} history={history} setHistory={show => setHistoryDay(show ? date : null)} />}
        {searching && !focus && <p className="armory-search-scope">Results across all rental statuses</p>}
        {!focus && !terms && <details className="armory-holds">
            <summary>Birthday reservations{holdsError ? ' · Could not load' : ''}</summary>
            <BirthdayHoldBoard firebase={firebase} isAdmin={isAdmin} rentalForms={rentalForms} archivedForms={archived}
                pickupHistoryPending={archivedDay !== date} pickupHistoryError={archiveError}
                rentalOptions={rentalOptions} birthdayHolds={birthdayHolds} holdsPending={holdsPending}
                holdsError={holdsError} availabilityTime={availabilityTime} />
        </details>}
        {unassigned.map(row => {
            const party = openPartyFor(rentalForms, row) || releasedPlayerForm(rentalForms,row);
            const path = row.groupId ? groupRentalLink(row.groupId, isAdmin) : checkInRentalLink(row.playerId, row.date, isAdmin);
            const draft = rentalForms.find(form => !form.complete && playerRentalMatch(form, row)) || (party && !party.complete && party);
            const standard = row.rentalPackage === 'standard';
            const quick = standard && !row.groupId && !row.groupEntryId && !draft && !hostedRentalsEnabled() &&
                path && packageOptions.length === 3 && !rentalForms.some(form=>playerRentalMatch(form,row));
            const note = draft ? rentalDraftProblem(draft) || 'Finish waiver review before pickup.' :
                !standard && !row.requestedGear ? 'Rental requested' : null;
            const description = [row.groupName, row.requestedGear, note].filter(Boolean).join(' · ');
            const canAssign = party?.complete && !isCardCleanupStarted(party);
            const selected = canAssign && visitMatches(assignment?.player, row) && assignment.formKey === party.key &&
                assignment.instance === party.createRequestId && assignment.player.groupEntryId === row.groupEntryId;
            return <article className="rental-pickup__player" key={JSON.stringify([row.playerId, row.checkedInAt, party?.key, party?.createRequestId])}>
                {!selected && <div className="armory-row"><div><h5>{row.displayName}</h5>
                    {standard && <PackageLabel />}
                    {description && <p className="rental-pickup__group">{description}</p>}
                </div>
                {quick ? <PackageHandoff player={row} items={packageOptions} rentalForms={rentalForms}
                    key={JSON.stringify([row.displayName,packageOptions.map(item=>item.value)])}
                    birthdayHolds={birthdayHolds} disabled={Boolean(removing || catalogPending || holdsPending || holdsError || error)}
                    onConfirm={details=>quickPickup(row,details)}
                    fallback={<Link className="btn btn-link" to={path+'&pickup=arrived'}>Full rental form</Link>}/> :
                canAssign ? <button type="button" className="btn btn-primary"
                    disabled={Boolean(removing || catalogPending || holdsPending || holdsError)}
                    onClick={() => setAssignment({player:row, formKey:party.key, instance:party.createRequestId})}>{party.checkInGroup ? 'Assign party gear' : 'Assign gear'}</button> :
                    isCardCleanupStarted(party) ? <p>This party rental is closing. Review it at the rental desk.</p> :
                    path ? <Link className="btn btn-primary" to={path+'&pickup=arrived'}>{draft ? 'Finish rental setup' : 'Assign gear'}</Link> :
                        <p>Look up this player in check-in to assign gear.</p>}
                {removeButton(row)}
                </div>}
                {selected && <LatePartyGear firebase={firebase} uid={uid} form={party} player={row} rentalForms={rentalForms}
                    rentalOptions={rentalOptions} birthdayHolds={birthdayHolds} disabled={Boolean(removing || catalogPending || holdsPending || holdsError)}
                    onCancel={() => setAssignment(null)} onVerifyAdmission={async () => {
                        const latest = await readDesk(actor.current.signal);
                        const player = latest.players.find(candidate => visitMatches(candidate, row) &&
                            candidate.groupId === row.groupId && candidate.groupEntryId === row.groupEntryId);
                        if (!player || latest.date !== row.date || latest.issued.some(receipt => visitMatches(receipt, row))) {
                            throw new Error('This pickup changed. Refresh the list and review the player’s check-in.');
                        }
                        return player;
                    }} onAssigned={() => {
                        setAssignment(null);
                        setQuery(row.displayName);
                        setStage('waiting');
                        setNotice('Gear assigned to ' + row.displayName + '. Enter the item numbers at handout.');
                        setRevision(value => value + 1);
                    }}/>}
            </article>;
        })}
        {visible.map(card => {
            const {form,admission} = card;
            const source = admission?.groupId ? groupRentalLink(admission.groupId,isAdmin) : admission && checkInRentalLink(admission.playerId,admission.date,isAdmin);
            const params = new URLSearchParams(source && card.stage !== 'desk' ? source.split('?')[1] : '');
            params.set('view','edit');
            params.set('form',String(form.key));
            if (form.createRequestId) params.set('instance',form.createRequestId);
            if (source && card.stage !== 'desk') params.set('pickup','arrived');
            const link = backPath + '?' + params;
            // Do not retain typed numbers if a party member or an assigned item changes.
            const identity = JSON.stringify([card.key,card.name,form.participants?.[card.person.personKey]?.ref,
                form.participants?.[card.person.personKey]?.groupEntryId, card.admission?.checkedInAt, card.pending?.rentalPackage,
                card.person.rows.map(row => [row.unitKey, row.id, row.value])]);
            return <ArmoryPlayer key={identity} card={card} onlyResult={onlyResult} formLink={link} formLabel={admission?.groupId ? 'Open party rental' : 'Open player rental'}
                removeAction={removeButton(card.pending,card)} packageOptions={packageOptions} firebase={firebase} onIssue={perform} onSync={perform}/>;
        })}
        {drafts.map(form => {
            const names = Object.values(form.participants || {}).map(player => player?.name)
                .filter(name => name && name !== form.name && (!terms || name.toLowerCase().includes(terms)));
            const hasPackage = queue.unassigned.some(row=>row.rentalPackage === 'standard' && playerRentalMatch(form,row));
            const params = new URLSearchParams({ view:'edit', form:String(form.key) });
            if (form.createRequestId) params.set('instance',form.createRequestId);
            return <article className="rental-pickup__player armory-row" key={form.key}>
                <div><h5>{form.name || 'Unfinished rental'}</h5>
                    {hasPackage && <PackageLabel />}
                    {names.length > 0 && <p className="rental-pickup__group">{names.slice(0,3).join(', ')}{names.length > 3 && ' + ' + (names.length - 3)}</p>}
                    <p className="rental-pickup__group">{rentalDraftProblem(form) || 'Finish waiver review before pickup.'}</p>
                </div>
                <Link className="btn btn-primary" to={backPath + '?' + params}>Finish rental setup</Link>
                {queue.unassigned.filter(row=>playerRentalMatch(form,row)).map(row=>
                    <div key={row.playerId} className="armory-draft-request">{row.displayName} {removeButton(row)}</div>)}
            </article>;
        })}
        {!desk && !error && <p role="status">Checking today’s rental admissions…</p>}
        {desk && !visible.length && !unassigned.length && !drafts.length && <p className="rental-pickup__message">{terms ? 'No matching rentals. Check the spelling or look up the player in check-in.' :
            focus ? 'No pickup for this rental. Show all rentals or check the original form.' :
            stage === 'waiting' ? 'No checked-in players are waiting for gear.' : stage === 'out' ? 'No gear is currently checked out.' :
            stage === 'returned' ? 'No completed returns to show today.' : stage === 'arrival' ? 'No renters awaiting check-in.' :
            stage === 'scheduled' ? 'No activated bookings for other field days.' : 'No pickups need desk review.'}</p>}
        {(!focus || focusedParty?.checkInGroup?.id) && <RentalPickupChoice key={focusedParty?.checkInGroup?.id || 'all'}
            groupId={focusedParty?.checkInGroup?.id} firebase={firebase} uid={uid} onSaved={message=>{setNotice(message);setRevision(value=>value+1);}} />}
    </section>;
}
