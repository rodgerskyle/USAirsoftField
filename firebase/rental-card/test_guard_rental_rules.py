"""Run offline with python3 -B -m unittest test_guard_rental_rules."""

import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from guard_rental_rules import build, PRIVATE

BASE = {'rules': {'rentals': {'.write': "auth !== null && auth.uid === 'staff'"},
                  'other': {'.read': False}}}


class Guards(unittest.TestCase):
    def test_preserves_permissions_and_validations(self):
        source = copy.deepcopy(BASE)
        source['rules']['rentals']['group'] = {'$key': {'.validate': "newData.hasChild('name')"}}
        result = build(source, 3)
        rentals = result['rules']['rentals']
        self.assertEqual(result['rules']['other'], source['rules']['other'])
        self.assertIn("(" + source['rules']['rentals']['.write'] + ") &&", rentals['.write'])
        self.assertIn("(newData.hasChild('name')) &&", rentals['group']['$key']['.validate'])
        self.assertIn('^(0|1|2|3)$', rentals['group']['$key']['.validate'])
        for i in range(4):
            self.assertIn('group/' + str(i) + '/rentalIssue', rentals['.write'])
        for path in PRIVATE:
            self.assertIs(result['rules'][path]['.read'], False)
            self.assertIs(result['rules'][path]['.write'], False)
        self.assertNotIn('closedGear', source['rules']['rentals'])
        with self.assertRaises(ValueError):
            build(result, 3)

    def test_refuses_overlapping_grants_and_bindings(self):
        changes = [
            ('.read', True), ('.write', 'auth !== null'), ('$wildcard', {}),
            ('_rentalIssueReviews/$item/.read', True), ('rentals/group/.write', True),
            ('rentals/group/$key/items/$item/.write', 'auth !== null'),
            ('rentals/$other', {}), ('rentals/group/7', {}), ('rentals/group/$id', {}),
            ('rentals/closedGear/slot', {}), ('rentals/.write', True),
            ('rentals/group/$key/verifiedCard/proofId', {}),
        ]
        for path, value in changes:
            with self.subTest(path=path), self.assertRaises(ValueError):
                source = copy.deepcopy(BASE)
                node = source['rules']
                *parts, last = path.split('/')
                for key in parts:
                    node = node.setdefault(key, {})
                node[last] = value
                build(source, 99)

    def test_bounds(self):
        for invalid in (True, 100, -1, 3.5, None):
            with self.assertRaises(ValueError):
                build(BASE, invalid)
        build(BASE, 0)
        build(BASE, 99)

    def test_refuses_duplicates_and_overwriting_files(self):
        script = str(Path(__file__).with_name('guard_rental_rules.py'))
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / 'current.json'
            target = Path(tmp) / 'candidate.json'
            command = [sys.executable, script, str(source), str(target), '--max-key', '2']
            source.write_text('{"rules":{}, "rules":{}}')
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertFalse(target.exists())
            source.write_text(json.dumps(BASE))
            subprocess.run(command, capture_output=True, check=True)
            previous = target.read_text()
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertEqual(previous, target.read_text())


if __name__ == '__main__':
    unittest.main()
