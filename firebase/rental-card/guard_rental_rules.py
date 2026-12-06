"""Generate a local, hosted-only RTDB rules candidate. No network or deployment."""

import argparse
import copy
import json
import os
from pathlib import Path
import re

FRAGMENT = Path(__file__).with_name('database-rules.fragment.json')
MAX_SUPPORTED_KEY = 99
PRIVATE = ('_rentalCardCleanup', '_rentalCardAttempts', '_rentalIssueReviews')


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate JSON key. Review the original rules.')
        result[key] = value
    return result


def read(path):
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)


def reject_grants(node, names, recurse=False):
    if not isinstance(node, dict):
        raise ValueError('Expected a JSON rule node.')
    for key, value in node.items():
        if key in names and value is not False and value != 'false':
            raise ValueError('Overlapping grants. Review root, private and rental permissions.')
        if recurse and not key.startswith('.'):
            reject_grants(value, names, recurse=True)


def conjunction(existing, new):
    if isinstance(existing, bool):
        existing = json.dumps(existing)
    if not isinstance(existing, str) or not existing.strip() or '//' in existing or '/*' in existing:
        raise ValueError('Cannot combine this rule expression safely.')
    return new if existing == new else f'({existing}) && ({new})'


def combine(node, fragment):
    """Preserve local validations. Refuse mixed literal and wildcard layouts."""
    if not isinstance(node, dict):
        raise ValueError('Expected an object on a protected path.')
    known = {key for key in node if not key.startswith('.')}
    added = {key for key in fragment if not key.startswith('.')}
    wild = {key for key in known | added if key.startswith('$')}
    if wild and (len(wild) > 1 or (known - added) or (wild & known and added - known)):
        raise ValueError('Ambiguous wildcard binding or explicit child rules. Review manually.')
    for key, value in fragment.items():
        if key == '.validate':
            node[key] = conjunction(node[key], value) if key in node else value
        elif key.startswith('.'):
            raise ValueError('Unexpected directive in rental fragment.')
        else:
            combine(node.setdefault(key, {}), value)


def slot(i):
    instance = f"data.child('group/{i}/createRequestId').val()"
    return (
        f"(!data.child('group/{i}/hostedCardVersion').exists() || newData.child('group/{i}').exists() || "
        f"(!data.child('group/{i}/rentalIssue').exists() && "
        f"!data.child('closedGear').child({instance}).exists() && "
        f"newData.child('closedGear').child({instance}).child('formKey').val() === '{i}'))"
    )


def balanced(parts):
    if len(parts) == 1:
        return parts[0]
    middle = len(parts) // 2
    return '(' + balanced(parts[:middle]) + ' && ' + balanced(parts[middle:]) + ')'


def build(source, max_key):
    if type(max_key) is not int or not 0 <= max_key <= MAX_SUPPORTED_KEY:
        raise ValueError('Choose an inclusive maximum key from 0 through 99.')
    if not isinstance(source, dict) or set(source) != {'rules'}:
        raise ValueError('Expected the complete RTDB rules document.')
    candidate = copy.deepcopy(source)
    root = candidate['rules']
    reject_grants(root, ('.read', '.write'))
    if any(name.startswith('$') for name in root):
        raise ValueError('Root wildcard. Review private paths manually.')
    for name in PRIVATE:
        branch = root.setdefault(name, {})
        reject_grants(branch, ('.read', '.write'), recurse=True)
        branch.setdefault('.read', False)
        branch.setdefault('.write', False)

    rentals = root.get('rentals')
    if not isinstance(rentals, dict):
        raise ValueError('Missing explicit rentals rules.')
    grant = rentals.get('.write')
    if not isinstance(grant, str) or not re.search(r'\bauth\b', grant):
        raise ValueError('Expected an existing authenticated grant on rentals.')
    if "group/0/hostedCardVersion" in grant:
        raise ValueError('Existing slot guard. Review the previous release manually.')
    for key, value in rentals.items():
        if not key.startswith('.'):
            reject_grants(value, ('.write',), recurse=True)

    fragment = read(FRAGMENT)['rules']
    if set(fragment) != set(PRIVATE) | {'rentals'}:
        raise ValueError('The fragment changed. Review it before use.')
    combine(rentals, fragment['rentals'])
    indices = range(max_key + 1)
    slots = balanced([slot(i) for i in indices])
    rentals['.write'] = conjunction(grant, 'auth !== null && newData.exists() && ' + slots)
    row = rentals['group']['$key']
    allowed = '|'.join(str(i) for i in indices)
    bounds = (
        f"!newData.child('hostedCardVersion').exists() || ($key.matches(/^({allowed})$/) && "
        "(!newData.child('returned').exists() || newData.child('returned').val() === false) && "
        "(data.child('complete').val() !== true || newData.child('complete').val() === true))"
    )
    row['.validate'] = conjunction(row['.validate'], bounds)
    return candidate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path, help='Current complete RTDB rules as strict JSON')
    parser.add_argument('candidate', type=Path, help='New output file. Must not exist.')
    parser.add_argument('--max-key', type=int, required=True, help='Highest allowed new rental key (0-99)')
    args = parser.parse_args()
    try:
        rules = build(read(args.source), args.max_key)
        content = json.dumps(rules, indent=2, ensure_ascii=False, allow_nan=False) + '\n'
        fd = os.open(args.candidate, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            output.write(content)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f'Refused. Manual review required. {error}\n')
    print(f'Local candidate only. New forms require hosted checkout and a key from 0 to {args.max_key}.')
    print('Review existing keys, permissions and RULES.md. Test the combined rules before enabling.')


if __name__ == '__main__':
    main()
