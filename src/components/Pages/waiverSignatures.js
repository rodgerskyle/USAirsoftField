import { waiverAge } from '../utils/waiverAge';

// A canvas that has not been saved yet can still contain another person's ink.
// Reset it as well as the stored images when the participant changes.
export function clearWaiverSignatures(form) {
  form.sigRef?.clear?.();
  form.sigRef2?.clear?.();
  return { participantImg: null, pgImg: null, saveButton: true, saveButton2: true };
}

export function waiverFieldEdit(form, name, value) {
  const patch = { [name]: value };
  if (name === 'dob') {
    const age = waiverAge(value);
    Object.assign(patch, { age, agecheck: age === null || age >= 18 });
  }
  if (form.state[name] === value) return patch;
  if (['pgname', 'pgphone'].includes(name)) {
    // At the desk, the participant signs before the guardian enters details.
    form.sigRef2?.clear?.();
    Object.assign(patch, { pgImg: null, saveButton2: true });
    if ('guardianManaged' in form.state) patch.guardianManaged = false;
  } else if (['fname', 'lname', 'dob', 'email', 'phone', 'address', 'city', 'state', 'zipcode'].includes(name)) {
    Object.assign(patch, clearWaiverSignatures(form));
    if ('acceptEmailSubscription' in form.state) patch.acceptEmailSubscription = false;
    if ('guardianManaged' in form.state) patch.guardianManaged = false;
  }
  return patch;
}
