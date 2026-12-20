import {Fragment} from 'react';
import {LuMenu} from 'react-icons/lu';

// A Quest controller's button drawn inline in text, so a player can match the words to the button
// under their thumb: a dark round cap with a pale letter. "menu" is the left controller's menu button
// and "stick" the thumbstick's top (the word itself stays in the text beside it).

export type ControllerButtonId = 'A' | 'B' | 'X' | 'Y' | 'menu' | 'stick';

const NAMES: Record<ControllerButtonId, string> = {
  A: 'A button', B: 'B button', X: 'X button', Y: 'Y button', menu: 'menu button', stick: 'thumbstick',
};

// The cap sits in the line like a letter: its letter shares the text's baseline, so it lines up with the
// words around it, and its overhang above and below is taken back by negative margins, so it never makes
// its line taller. The menu and stick caps keep a hidden letter for that baseline.
export function ControllerButton({id}: {id: ControllerButtonId}) {
  const letter = id.length === 1;
  const cap: React.CSSProperties = {
    display: 'inline-grid', placeItems: 'center', verticalAlign: 'baseline',
    width: '1.5em', height: '1.5em', borderRadius: '50%', margin: '-0.4em 0.15em',
    background: 'radial-gradient(circle at 35% 30%, #4a4a52, #1d1d22 70%)',
    border: '1px solid #6b6b75', boxShadow: '0 1px 2px rgba(0,0,0,0.6)',
    color: '#ececf1', fontSize: '0.85em', fontWeight: 700, lineHeight: 1, fontFamily: 'inherit',
  };
  const cell: React.CSSProperties = {gridArea: '1 / 1', display: 'flex'};
  return (
    <span role="img" aria-label={NAMES[id]} title={NAMES[id]} style={cap}>
      <span style={{gridArea: '1 / 1', visibility: letter ? 'visible' : 'hidden'}}>{letter ? id : 'A'}</span>
      {id === 'menu' && <span style={cell}><LuMenu size="0.85em"/></span>}
      {id === 'stick' && (
        <span style={cell}><span style={{width: '0.75em', height: '0.75em', borderRadius: '50%', border: '1.5px solid #9a9aa5'}}/></span>
      )}
    </span>
  );
}

const TOKEN = /\[(A|B|X|Y|menu|stick)\]/;

/** Text with controller buttons: each [A], [B], [X], [Y], [menu] or [stick] is drawn as the button. */
export function WithButtons({text}: {text: string}) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((part, index) => index % 2
        ? <ControllerButton key={index} id={part as ControllerButtonId}/>
        : <Fragment key={index}>{part}</Fragment>)}
    </>
  );
}
