export function confirmInventoryChange(title, lines = []) {
    return window.confirm([title, '', ...lines].join('\n').trimEnd()) === true;
}
