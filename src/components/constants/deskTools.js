import {
  faBoxOpen, faCalendar, faCalendarDays, faClipboardList, faComments, faGift, faIdCard,
  faMapMarkedAlt, faMusic, faPeopleGroup, faQrcode, faSearch, faStopwatch, faTrophy, faTv, faUserCheck,
  faUserGear, faUserPen, faUserPlus, faScrewdriverWrench,
} from '@fortawesome/free-solid-svg-icons';
import { fieldStaffPaths } from './fieldStaffApi';
import { officialAccountRoles } from './roles';

export const operationLinks = {
  briefing: fieldStaffPaths.missionTools,
  seriesTV: 'https://app.usairsoftfield.com/operation-series-tv.html',
  hivefall: 'https://app.usairsoftfield.com/#staff-operation-series/hivefall',
  tv: fieldStaffPaths.tv,
  hivefallTV: fieldStaffPaths.tv + '?event=hivefall',
};

export function canUseOperations(roles) {
  const { ADMIN, STATIC, WAIVER } = officialAccountRoles(roles);
  return Boolean(ADMIN && !(STATIC && WAIVER));
}

export const adminToolGroups = [
  {
    id: 'game-day',
    title: 'Game day',
    actions: [
      { title: 'Player Check-In', description: 'Scan members, check in walk-ons or welcome a party.', path: fieldStaffPaths.checkIn, icon: faUserCheck },
      { title: 'Manage Groups', description: 'Find a booking and update its guest list.', path: fieldStaffPaths.groups, icon: faPeopleGroup },
      { title: 'Rentals', description: 'Find a player, assign gear, record pickup or take a return.', path: '/admin/rentalform', icon: faBoxOpen, waiverDesk: true },
      { title: 'Round Controls', description: 'Run the briefing, review the lineup and score the round.', path: fieldStaffPaths.rounds, icon: faStopwatch },
      { title: 'Wins & Losses', description: 'Look up or correct an individual player’s result.', path: '/admin/scores', icon: faTrophy },
    ],
  },
  {
    id: 'operation-series',
    title: 'USAW Operation Series',
    actions: [
      { title: 'Event desk', path: fieldStaffPaths.operations, icon: faCalendarDays },
      { title: 'Event round controls', path: fieldStaffPaths.operations + '?view=rounds', icon: faStopwatch },
      { title: 'Series history', path: fieldStaffPaths.operations + '?view=history', icon: faTrophy },
      { title: 'Operation Series TV', path: operationLinks.seriesTV, icon: faTv },
      { title: 'Hivefall controls', path: fieldStaffPaths.operations + '?view=hivefall', icon: faMapMarkedAlt },
      { title: 'Hivefall TV', path: operationLinks.hivefallTV, icon: faTv },
    ],
  },
  {
    id: 'holiday-tv',
    title: 'Holiday TV',
    actions: [
      { title: 'Holiday themes & sound', path: 'https://app.usairsoftfield.com/#staff-holiday-tv', icon: faMusic },
      { title: 'Barracks Game Day TV', path: fieldStaffPaths.tv, icon: faTv },
    ],
  },
  {
    id: 'membership',
    title: 'Membership',
    actions: [
      { title: 'New Member', shortTitle: 'New member', path: '/admin/signup', icon: faUserPlus, waiverDesk: true },
      { title: 'Renew Member', shortTitle: 'Renew member', path: '/admin/renewal', icon: faUserGear, waiverDesk: true },
      { title: 'Verify Membership', path: fieldStaffPaths.membership, icon: faIdCard },
      { title: 'Check Free Games', path: '/admin/freegames', icon: faGift, waiverDesk: true },
    ],
  },
  {
    id: 'waivers-parties',
    title: 'Waivers & parties',
    actions: [
      { title: 'Search Waiver', shortTitle: 'Find a waiver', path: '/admin/waiverlookup', icon: faSearch, waiverDesk: true },
      { title: 'Scan Waiver', path: '/admin/scanwaiver', icon: faQrcode, waiverDesk: true },
      { title: 'Sign Waiver', path: '/admin/waiverform', icon: faUserPen, waiverDesk: true },
      { title: 'Party Calendar', path: '/admin/birthday', icon: faCalendar, waiverDesk: true },
    ],
  },
  {
    id: 'field-operations',
    title: 'Field operations',
    actions: [
      { title: 'Field Game Days', path: '/schedule', icon: faCalendarDays },
      { title: 'Rotation & Briefings', path: fieldStaffPaths.missionTools, icon: faClipboardList },
      { title: 'Skirmesh Equipment', path: 'https://app.usairsoftfield.com/index.html#staff-skirmesh', icon: faBoxOpen },
      { title: 'Live Field Monitor', path: fieldStaffPaths.liveMap, icon: faMapMarkedAlt },
      { title: 'Team Reports', path: fieldStaffPaths.reports, icon: faComments },
      { title: 'Player Feedback', path: fieldStaffPaths.feedback, icon: faComments },
    ],
  },
  {
    id: 'tech-shop',
    title: 'Tech shop',
    actions: [
      { title: 'Tech Work', description: 'Receive replicas, assign totes and track repairs through pickup.', path: '/admin/tech-work', icon: faScrewdriverWrench },
    ],
  },
];

export function adminGroupsFor(roles) {
  return canUseOperations(roles) ? adminToolGroups :
    adminToolGroups.filter(group => group.id !== 'operation-series' && group.id !== 'holiday-tv');
}

// The same waiver tools are mounted under two route prefixes.
export function waiverToolGroups(base) {
  return adminToolGroups.map(group => ({
    ...group,
    actions: group.actions.filter(tool => tool.waiverDesk).map(tool => ({
      ...tool, path: tool.path.replace(/^\/admin\//, base + '/'),
    })),
  })).filter(group => group.actions.length > 0);
}
