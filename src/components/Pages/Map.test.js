import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import FieldMap from './Map';
import { boundaries } from './skirmesh-boundaries';

function viewer() {
    render(<HelmetProvider><FieldMap /></HelmetProvider>);
    const picker = screen.getByRole('combobox', { name: 'Find a landmark' });
    const viewport = screen.getByRole('region', { name: 'Scrollable field map' });
    const zoom = screen.getByLabelText('Map zoom');
    const choose = id => fireEvent.change(picker, { target: { value: String(id) } });
    return { picker, viewport, zoom, choose };
}

test('a new field landmark is centered even if the previous choice had the same zoom', () => {
    const { picker, viewport, zoom, choose } = viewer();
    Object.defineProperties(viewport, {
        clientWidth: { value: 1000 }, clientHeight: { value: 562 },
        scrollWidth: { value: 3000 }, scrollHeight: { value: 1688 },
    });
    expect(picker).toHaveValue('');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
    choose(14);
    expect(zoom).toHaveTextContent('300%');
    expect(viewport.querySelector('[data-landmark="14"]')).toHaveAttribute('d', boundaries[14].d);
    const previousX = viewport.scrollLeft;
    choose(86);
    expect(picker).toHaveDisplayValue('Kill House');
    expect(viewport.scrollLeft).toBeLessThan(previousX);
    expect(viewport.scrollLeft).toBeCloseTo(1120 - 500);
    expect(viewport.scrollTop).toBeCloseTo(1255 - 281);
    expect(viewport.querySelectorAll('[data-landmark]')).toHaveLength(1);
    expect(viewport.querySelector('[data-landmark="86"]')).toHaveAttribute('d', boundaries[86].d);
    fireEvent.click(screen.getByRole('button', { name: 'Fit map' }));
    expect(zoom).toHaveTextContent('100%');
    expect(picker).toHaveValue('');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
});

test('the field viewer includes spawns, renamed locations and each new outline and resets from All locations', () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(zoom).toHaveTextContent('400%');
    expect(viewport.querySelector('[data-landmark="90"]')).toBeInTheDocument();
    choose('');
    expect(zoom).toHaveTextContent('100%');
    expect(viewport.querySelector('[data-landmark]')).toBeNull();
});
