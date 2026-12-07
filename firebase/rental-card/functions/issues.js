'use strict';
const {createHash} = require('node:crypto');
const {HttpsError} = require('firebase-functions/v2/https');
const {authorize, identifier} = require('./staff');
const {allReturned} = require('./cleanup');

const entries = data => Object.entries(data || {}).filter(([, row]) => row != null);
const rows = data => entries(data).map(([, row]) => row);
const keyOf = v => identifier(v) ? v : Number.isSafeInteger(v) && v >= 0 ? String(v) : null;
const label = v => typeof v === 'string' && v.trim() && v.length <= 256 ? v :
  Number.isFinite(v) ? String(v) : null;
const reference = value => typeof value === 'string' && /^[a-zA-Z0-9_.:#-]{3,100}$/.test(value) &&
  /[a-zA-Z]/.test(value) && !/(?:ccof|cnon):/i.test(value) && !/\d{12,}/.test(value.replace(/[^a-z0-9]/gi, ''));
const changed = () => new HttpsError('failed-precondition', 'The incident or missing items changed. Reopen this rental and review it again.');
const invalid = () => new HttpsError('invalid-argument', 'Confirm the incident, missing items and settlement decision. Enter receipt references only.');
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const fields = ['key','createRequestId','issueId','decision','losses','incidentIds','amountCents','approvalReference','settlementReference'];
const lossFields = ['personKey','unitKey','operationId','number','value'];

function loss(row) {
  if (!row || !identifier(row.operationId) || !keyOf(row.personKey) || !keyOf(row.unitKey) ||
      !label(row.number) || !label(row.value)) throw invalid();
  return {personKey:keyOf(row.personKey), unitKey:keyOf(row.unitKey), operationId:row.operationId,
    number:label(row.number), value:label(row.value)};
}
const sorted = list => list.sort((a,b) => a.operationId < b.operationId ? -1 : a.operationId > b.operationId ? 1 : 0);

function review(input, manager) {
  const {key, createRequestId, issueId, losses, incidentIds, decision, amountCents,
    approvalReference, settlementReference} = input || {};
  if (!keyOf(key) || !identifier(createRequestId) || !identifier(issueId) ||
      !Array.isArray(losses) || !Array.isArray(incidentIds) || incidentIds.length > 500 ||
      losses.length > incidentIds.length || !incidentIds.every(identifier) || !incidentIds.includes(issueId) ||
      Object.keys(input).some(field => !fields.includes(field))) throw invalid();
  const receipt = {manager, decision, incidentIds:[...incidentIds].sort(), losses:sorted(losses.map(row => {
    if (!row || Object.keys(row).some(field => !lossFields.includes(field))) throw invalid();
    return loss(row);
  }))};
  if (decision === 'settled-externally') {
    if (!reference(approvalReference) || !reference(settlementReference) ||
        approvalReference.toLowerCase() === settlementReference.toLowerCase() ||
        !Number.isSafeInteger(amountCents) || amountCents < 1 || amountCents > 100000000) throw invalid();
    Object.assign(receipt, {approvalReference, settlementReference, amountCents});
  } else if (decision !== 'no-charge' || amountCents != null || approvalReference != null || settlementReference != null) {
    throw invalid();
  }
  const digest = createHash('sha256').update(JSON.stringify([keyOf(key),createRequestId,issueId,receipt])).digest('hex');
  return {key:keyOf(key), createRequestId, issueId, receipt:{...receipt, digest, at:Date.now()}};
}

// Review every incident since the previous resolution, including missing
// items found in the meantime. Only still-outstanding numbers are losses.
function checkIncidents(form, receipt) {
  const reviewed = new Set(rows(form.issueResolutions).flatMap(r => rows(r.incidentIds)));
  const events = entries(form.gearHistory).filter(([id,e]) =>
    !reviewed.has(id) && (e.condition === 'damaged' || e.action === 'missing'));
  if (!same(receipt.incidentIds, events.map(([id]) => id).sort())) throw changed();
  const losses = [];
  for (const [operationId, event] of events) {
    if (event.action !== 'missing') continue;
    const items = rows(event.items);
    if (items.length !== 1) throw changed();
    const item = items[0];
    const claim = loss({...item, number:item.from, operationId});
    const unit = form.participants?.[claim.personKey]?.rentals?.[claim.unitKey];
    if (!unit || String(unit.number) !== claim.number || String(unit.value) !== claim.value ||
        (item.id && unit.id !== item.id)) throw changed();
    if (unit.gearOperation !== operationId) {
      if (unit.checked !== true || unit.stockReleased !== true || !unit.returnedAt ||
          form.gearHistory?.[unit.gearOperation]?.action !== 'return') throw changed();
      continue;
    }
    if (unit.checked || unit.stockReleased || unit.returnedAt || unit.lostAt ||
        !Number.isSafeInteger(unit.issuedAt) || unit.issuedAt <= 0 || unit.issuedAt > receipt.at) throw changed();
    losses.push(claim);
  }
  if (!same(receipt.losses, sorted(losses))) throw changed();
}

const whole = v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) &&
  Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : null;

// Match the rental desk's heldCount, including aggregate legacy reservations.
function heldCount(groups, option) {
  let total = rows(option.repairHolds).length + rows(option.trialHolds).length;
  const holds = unit => String(unit.value) === String(option.value) && !unit.stockReleased;
  for (const form of rows(groups)) {
    if (form.returned) continue;
    for (const unit of rows(form.available).filter(holds)) {
      const aggregate = !form.createRequestId && (!unit.id || unit.id === option.id);
      total += (aggregate && whole(unit.amount)) || 1;
    }
    for (const person of rows(form.participants)) total += rows(person.rentals).filter(holds).length;
  }
  return total;
}

function writeOff(desk, form, issueId, receipt) {
  const participants = {...form.participants}, options = {...desk.options};
  const counts = new Map();
  for (const row of receipt.losses) {
    const {personKey, unitKey, value} = row;
    const person = participants[personKey], unit = person.rentals[unitKey];
    participants[personKey] = {...person, rentals:{...person.rentals, [unitKey]:{
      ...unit, lostAt:receipt.at, lossResolutionId:issueId, checked:true, stockReleased:true,
    }}};
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  for (const [value, count] of counts) {
    const matches = entries(options).filter(([,opt]) => String(opt.value) === value);
    const [slot, opt] = matches[0] || [];
    const stock = whole(opt?.stock), max = whole(opt?.max);
    if (matches.length !== 1 || stock === null || max === null || stock < count ||
        max < stock || stock < heldCount(desk.group,opt)) {
      throw new HttpsError('failed-precondition', 'Recount this item and check its inventory maximum before recording the loss.');
    }
    // Both owned and held fall together. Availability never increases.
    options[slot] = {...opt, stock:stock-count, max:max-count};
  }
  return {participants, options};
}

function needsReview(current, {createRequestId, issueId, receipt}) {
  if (current?.createRequestId !== createRequestId || current.hostedCardVersion !== 1) throw changed();
  const prior = current.issueResolutions?.[issueId];
  if (prior?.digest === receipt.digest && !current.rentalIssue) return false;
  if (prior || current.returned || current.rentalIssue?.status !== 'open' ||
      current.rentalIssue.operationId !== issueId || current.cardCleanupStatus) throw changed();
  checkIncidents(current, receipt);
  return true;
}

async function resolveRentalIssue(request, services) {
  const uid = await authorize(request, services, true);
  const input = review(request.data, uid);
  const {key, createRequestId, issueId, receipt} = input;
  needsReview((await services.db.ref('rentals/group/' + key).get()).val(), input);
  // Stage private payment references first. Only a matching digest on the
  // form or archive confirms commitment if the final audit update is lost.
  const audit = services.db.ref('_rentalIssueReviews/' + receipt.digest);
  const details = {key, createRequestId, issueId, ...receipt};
  await audit.transaction(old => old || {...details,status:'submitted'}, undefined, false);
  const {approvalReference, settlementReference, ...summary} = receipt;
  let failure;
  const result = await services.db.ref('rentals').transaction(desk => {
    failure = undefined;
    if (desk === null) return null;
    try {
      const current = desk.group?.[key];
      if (!needsReview(current, input)) return desk;
      const next = {...current, issueResolutions:{...current.issueResolutions, [issueId]:summary}};
      delete next.rentalIssue;
      const after = {...desk, group:{...desk.group, [key]:next}};
      if (receipt.losses.length) {
        const changes = writeOff(desk, current, issueId, receipt);
        next.participants = changes.participants;
        after.options = changes.options;
      }
      if (allReturned(next)) next.cardCleanupRequested = true;
      return after;
    } catch (error) {
      failure = error;
      return undefined;
    }
  }, undefined, false);
  const recorded = result.snapshot.val()?.group?.[key]?.issueResolutions?.[issueId];
  if (!result.committed || recorded?.digest !== receipt.digest) {
    throw failure || changed();
  }
  await audit.set({...details,at:recorded.at,status:'resolved'});
  return {resolved:true};
}

module.exports = {resolveRentalIssue};
