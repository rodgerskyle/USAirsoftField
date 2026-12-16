import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { todayAtField } from '../constants/gameDayRecap';
import MyGameDay from './MyGameDay';
import ReportNotice from './ReportNotice';

const report = { id: 17, reviewedAt: '2026-12-15T21:10:00.000Z', name: '<b>Test Arena</b>' };
const router = child => <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{child}</MemoryRouter>;
const notice = () => screen.queryByRole('complementary', { name: 'Game report' });
const original = global.fetch;
afterEach(() => {
  global.fetch = original;
  localStorage.clear();
});

test('My Game Day carries the private report link without any additional request', async () => {
  const auth = { currentUser: { uid: 'player-day', getIdToken: async () => 'sample' } };
  global.fetch = jest.fn(async () => ({ ok:true, json:async () => ({
    date:todayAtField(), checkedIn:false, latestReport:report,
  }) }));
  const view = router(<MyGameDay auth={auth} uid="player-day" />);
  const page = render(view);
  expect(notice()).toBeNull();
  const link = await screen.findByRole('link', { name:'View reports' });
  expect(link).toHaveAttribute('href', '/account?section=skirmesh&reports=1');
  expect(notice()).toHaveTextContent(report.name);
  expect(notice().querySelector('b')).toBeNull();
  expect(notice()).not.toHaveTextContent(/earned|award|badge|patch/i);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/my-game-day',
    expect.objectContaining({ cache:'no-store', credentials:'omit' }));
  fireEvent.click(link);
  expect(notice()).toBeNull();
  page.unmount();
  render(router(<ReportNotice uid="player-day" report={report} />));
  expect(notice()).toBeNull();
  expect(JSON.stringify(localStorage)).not.toMatch(/Test Arena|sample|callSign/);
});

test('dismissal belongs to one member and review, even on a shared device', () => {
  const view = (uid, data) => router(<ReportNotice uid={uid} report={data} />);
  const { rerender } = render(view(null, report));
  expect(notice()).toBeNull();
  rerender(view('player-a', report));
  fireEvent.click(screen.getByRole('button', { name:'Dismiss' }));
  rerender(view('player-a', {...report}));
  expect(notice()).toBeNull();
  rerender(view('player-b', report));
  expect(notice()).toBeVisible();
  rerender(view('player-a', {...report, reviewedAt:'2026-12-15T22:00:00Z'}));
  expect(notice()).toBeVisible();
  for (const data of [null, {...report, reviewedAt:null}, {...report, id:0}, {...report, name:' '}]) {
    rerender(view('player-b', data));
    expect(notice()).toBeNull();
  }
});
