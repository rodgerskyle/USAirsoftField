// Only the standard field items are eligible for quick assignment. A vest
// travels as one numbered unit with its two magazines and loader.
export const packageContents = 'Rental gun, vest with 2 magazines and a loader, and mask';
const inventoryNames = [
    ['m4 rental', 'm4 rental w/ battery', 'm4 rental with battery', 'rental gun'],
    ['condor vest', 'rental vest', 'vest'],
    ['full face mask', 'rental mask', 'mask'],
];

export function standardItems(rentalOptions) {
    const options = Object.values(rentalOptions || {}).filter(item => item && String(item.value ?? '').trim());
    const items = inventoryNames.map(names => {
        const matches = options.filter(item => names.includes(String(item.label || item.value).trim().toLowerCase()));
        return matches.length === 1 ? matches[0] : null;
    });
    if (items.some(item => !item || options.filter(o => String(o.value) === String(item.value)).length !== 1)) return [];
    return items;
}
