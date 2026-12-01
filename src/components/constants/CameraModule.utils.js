export const normalizeRentalGroups = (groupsObj = {}) => {
  const groupsObject = {};
  const groups = [];
  const groupIndex = Object.create(null);
  const active = Object.entries(groupsObj || {}).filter(([, group]) => group?.name && !group.returned);
  const nameCounts = new Map();
  for (const [, group] of active) nameCounts.set(group.name, (nameCounts.get(group.name) || 0) + 1);
  for (const [key, group] of active) {
    let label = group.name;
    if (nameCounts.get(label) > 1) label += ' (rental ' + key + ')';
    while (Object.hasOwn(groupIndex, label) || (label !== group.name && nameCounts.has(label))) label += ' #' + key;
    groupsObject[key] = { ...group, index: key };
    groups.push(label);
    groupIndex[label] = key;
  }
  return { groups, groupsObject, groupIndex };
};
