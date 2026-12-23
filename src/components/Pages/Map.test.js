import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import FieldMap from './Map';
import { boundaries } from './skirmesh-boundaries';
import { fieldLandmarks, installFieldMap } from './skirmesh-layouts';

function viewer() {
    render(<HelmetProvider><FieldMap /></HelmetProvider>);
    const picker = screen.getByRole('combobox', { name: 'Find a landmark' });
    const viewport = screen.getByRole('region', { name: 'Scrollable field map' });
    const zoom = screen.getByLabelText('Map zoom');
    const scale = () => parseInt(zoom.textContent, 10) / 100;
    Object.defineProperties(viewport, {
        clientWidth: { value: 800 }, clientHeight: { value: 450 },
        scrollWidth: { get: () => 800 * scale() }, scrollHeight: { get: () => 450 * scale() },
    });
    const choose = id => fireEvent.change(picker, { target: { value: String(id) } });
    return { picker, viewport, zoom, choose };
}

test('selecting a landmark highlights it without zooming or panning the full field', () => {
    const { picker, viewport, zoom, choose } = viewer();
    const image = screen.getByRole('img', { name: 'Official US Airsoft World field layout' });
    const preview = image.getAttribute('src');
    expect(picker).toHaveValue('');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
    choose(14);
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark="14"]')).toHaveAttribute('d', boundaries[14].d);
    choose(86);
    expect(picker).toHaveDisplayValue('Kill House');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(image).toHaveAttribute('src', preview);
    expect(viewport.querySelectorAll('[data-landmark]')).toHaveLength(1);
    expect(viewport.querySelector('[data-landmark="86"]')).toHaveAttribute('d', boundaries[86].d);
    fireEvent.click(screen.getByRole('button', { name: 'Fit map' }));
    expect(zoom).toHaveTextContent('100%');
    expect(picker).toHaveValue('');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
});

test('switching or clearing landmarks preserves manual zoom and pan until Fit map is pressed', () => {
    const { picker, viewport, zoom, choose } = viewer();
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
    choose(71);
    for (const level of [150, 200, 300, 400]) {
        fireEvent.click(zoomIn);
        expect(zoom).toHaveTextContent(level + '%');
        expect(viewport.querySelector('[data-landmark="71"]')).toBeInTheDocument();
        viewport.scrollLeft = 179;
        viewport.scrollTop = 63;
        for (const id of [74, '', 71]) {
            choose(id);
            expect(picker).toHaveValue(String(id));
            expect(viewport.querySelectorAll('[data-landmark]')).toHaveLength(id === '' ? 0 : 1);
            expect(zoom).toHaveTextContent(level + '%');
            expect(viewport.scrollLeft).toBe(179);
            expect(viewport.scrollTop).toBe(63);
        }
    }
    expect(zoomIn).toBeDisabled();
    fireEvent.click(zoomOut);
    expect(zoom).toHaveTextContent('300%');
    expect(picker).toHaveDisplayValue('Armory');
    fireEvent.click(screen.getByRole('button', { name: 'Fit map' }));
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.scrollLeft).toBe(0);
    expect(viewport.scrollTop).toBe(0);
    expect(picker).toHaveValue('');
    expect(zoomOut).toBeDisabled();
});

test('the field viewer includes spawns, renamed locations and each new outline at full field scale', () => {
    const { picker, viewport, zoom, choose } = viewer();
    const ids = Array.from(picker.options, option => option.value);
    expect(ids).toHaveLength(92);
    expect(new Set(ids)).toEqual(new Set(['', ...Object.keys(boundaries)]));
    choose(0);
    expect(picker).toHaveDisplayValue('Alpha Spawn');
    expect(viewport.querySelector('[data-landmark="0"]')).toBeInTheDocument();
    choose(23);
    expect(picker).toHaveDisplayValue("Dune's Dinner");
    for (let id = 71; id <= 90; id++) {
        choose(id);
        expect(viewport.querySelector('[data-landmark]')).toHaveAttribute('d', boundaries[id].d);
    }
    expect(picker).toHaveDisplayValue('Utilities Building');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark="90"]')).toBeInTheDocument();
    choose('');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
});

test('a map refresh updates a selected outline in place and clears a retired selection without moving the view', () => {
    const { picker, viewport, zoom, choose } = viewer();
    const original = fieldLandmarks.map(place => ({ ...place, ...boundaries[place.id] })).sort((a, b) => a.id - b.id);
    const locations = original.map(place => ({ ...place }));
    choose(71);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    viewport.scrollLeft = 100;
    viewport.scrollTop = 90;
    locations[71].name = 'West Armory';
    locations[71].d = 'M 425,550 L 480,550 L 480,650 L 425,650 Z';
    act(() => { installFieldMap({ revision: 1, locations }); });
    expect(picker).toHaveDisplayValue('West Armory');
    expect(viewport.querySelector('[data-landmark="71"]')).toHaveAttribute('d', locations[71].d);
    locations[71].retired = true;
    act(() => { installFieldMap({ revision: 2, locations }); });
    expect(picker).toHaveValue('');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
    expect(zoom).toHaveTextContent('150%');
    expect(viewport.scrollLeft).toBe(100);
    expect(viewport.scrollTop).toBe(90);
    act(() => { installFieldMap({ revision: 3, locations: original }); });
});
