import React, { useRef, useState } from 'react';

const mapSource = 'USAW Modern Field Map';

export default function FieldMapSync({ request }) {
    const [preview, setPreview] = useState(null);
    const [message, setMessage] = useState('');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const data = useRef(null);

    function reset() {
        setPreview(null);
        setMessage('');
        setProblem('');
    }

    async function compare(file) {
        reset();
        data.current = null;
        if (!file) return;
        setBusy(true);
        try {
            if (file.size > 512 * 1024) throw new Error('The file exceeds 512 KB.');
            const source = JSON.parse(await file.text());
            if (source?.mapId !== 1866 || source?.width !== 3000 || source?.height !== 1688 ||
                !Array.isArray(source?.rows) || !source.rows.length) {
                throw new Error('Choose the saved USAW Modern Field Map data.');
            }
            const snapshot = { mapId: 1866, width: 3000, height: 1688, rows: source.rows };
            const result = await request('/api/skirmesh/games', {
                method: 'POST', body: { ...snapshot, action: 'previewFieldMap' },
            });
            if (!Number.isSafeInteger(result?.revision) || !Number.isInteger(result?.count)) {
                throw new Error('Unable to compare the map. Try again.');
            }
            data.current = snapshot;
            setPreview(result);
        } catch (error) {
            setProblem(error instanceof SyntaxError ? 'Choose a valid map JSON file.' : error.message);
        } finally {
            setBusy(false);
        }
    }

    async function publish() {
        if (busy || !data.current || !preview?.canSave) return;
        setBusy(true);
        setProblem('');
        try {
            const result = await request('/api/skirmesh/games', {
                method: 'POST', body: { ...data.current, action: 'saveFieldMap', revision: preview.revision },
            });
            if (!result.saved) throw new Error('Check the current map and compare again.');
            setMessage('Published map version ' + result.revision + ' with ' + result.count + ' landmarks for the website and app.');
            setPreview(null);
            data.current = null;
        } catch (error) {
            setProblem(error.message);
            if (error.status === 409) setPreview(null);
        } finally {
            setBusy(false);
        }
    }

    return <details className="field-rounds-panel">
        <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Skirmesh map sync</summary>
        <p>Compare a saved copy of {mapSource} with the website and Field Companion.
            Publishing updates location names and outlines. It leaves the round schedule and TV controls alone.</p>
        <label>Compare saved map
            <input className="form-control" type="file" accept=".json,application/json" disabled={busy}
                onChange={event => { const file = event.target.files[0]; event.target.value = ''; void compare(file); }} />
        </label>
        {busy && <p role="status">Checking map data…</p>}
        {problem && <p role="alert" className="field-rounds-error">{problem}</p>}
        {message && <p role="status">{message}</p>}
        {preview && <div>
            <p role="status">{preview.count} landmarks · {preview.different ? 'Review changes before publishing.' :
                preview.canSave ? 'Matches the current map. Ready to start syncing.' : 'Maps are up to date.'}</p>
            {[['Added', preview.added], ['Updated', preview.changed], ['Retired', preview.retired]].map(([label, items]) =>
                items?.length ? <p key={label}><strong>{label}</strong> · {items.join(', ')}</p> : null)}
            {preview.canSave && <button type="button" className="btn btn-primary" disabled={busy}
                onClick={publish}>Publish map to website and app</button>}
        </div>}
    </details>;
}
