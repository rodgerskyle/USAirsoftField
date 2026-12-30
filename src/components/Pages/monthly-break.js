import { useLayoutEffect, useRef, useState } from 'react';
import { breakSpot } from './break-rotation';

// Keep one rotation per intermission when a poll replaces or revises the board.
export function useMonthlyBreak({ board, now, current, upcoming, blocked, hasWinner = true }) {
    const gap = useRef({});
    const [spot, setSpot] = useState(null);
    useLayoutEffect(() => {
        setSpot(breakSpot(gap.current, { board, now, current, upcoming, blocked, hasWinner }));
    }, [board, now, current, upcoming, blocked, hasWinner]);
    return spot;
}
