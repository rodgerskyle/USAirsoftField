import replayAudio from './skirmesh-calls.mp3';
import fieldMap from '../../assets/MapHigherRes.png';
import React, { useEffect, useRef } from 'react';
import { mountSpectator } from './skirmesh-spectator';
import './skirmesh-spectator.css';

export default function LiveSkirmesh() {
  const root = useRef(null);
  useEffect(() => mountSpectator(root.current, 'https://app.usairsoftfield.com/api/skirmesh/live', '', fieldMap, replayAudio), []);
  return <div id="usaw-live-game" ref={root} tabIndex={-1} style={{minWidth:0, scrollMarginTop:'6rem'}} />;
}
