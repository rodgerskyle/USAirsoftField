import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { get } from 'firebase/database';
import WaiverMemberPicker from './WaiverMemberPicker';

jest.mock('firebase/database', () => ({ get: jest.fn() }));
jest.mock('react-bootstrap-typeahead', () => ({
  AsyncTypeahead: ({ onChange }) => <button onClick={() => onChange([{id:'fixture-player',name:'Callsign'}])}>Choose player</button>,
}));

function pick(profile) {
  get.mockResolvedValueOnce({ val: () => profile });
  const onChange = jest.fn();
  render(<WaiverMemberPicker firebase={{user: uid => 'users/' + uid}} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', {name:'Choose player'}));
  expect(onChange).toHaveBeenCalledWith({id:'fixture-player',name:'Callsign',unverified:true});
  return onChange;
}

test('the desk verifies the chosen eligible player and keeps profile details out of the selection', async () => {
  const onChange = pick({name:'Sample Player', username:'Callsign', email:'fixture@example.test', dob:'1999-01-01'});
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({id:'fixture-player', name:'Sample Player', username:'Callsign'}));
  expect(get).toHaveBeenCalledWith('users/fixture-player');
});

test.each([{under13:true}, {dob:'2018-03-01'}, {privacyRestricted:true}])('a restricted selection stays unverified and directs staff to the guest path (%p)', async flags => {
  const onChange = pick({name:'Sample Player', ...flags});
  expect(await screen.findByRole('alert')).toHaveTextContent('guest waiver');
  expect(onChange).toHaveBeenCalledTimes(1);
});
