import {useState} from 'react';
import type {ReactNode} from 'react';
import {LuPlus} from 'react-icons/lu';
import {Box, Button, Flex, Stack, Text} from '@chakra-ui/react';
import {Switch} from '../components/chakra-ui/switch.tsx';

type Listed = {name: string; modifiedUtc?: string; createdUtc?: string; production?: boolean};
/** Something a preset holds: a small icon at the end of its button, and its name in the button's title. */
export type PresetMark = {label: string; icon: ReactNode};

// As Musicality names its scene saves, in local time: 2026-05-11--00.33.25.
const stamp = (utc: string) => {
  const d = new Date(utc);
  const two = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? '' :
    `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}--${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
};

/**
 * A titled list of presets, as the theremin menu and the voice editor show them: one button per
 * preset (the loaded one solid) and, where presets can be deleted, a × beside each that asks once.
 * With onProduction (the editors), a switch on each marks it for the production build.
 * With confirmLoad (set while there are unsaved changes), a first press asks before discarding them.
 */
export function PresetList<T extends Listed>({title, presets, current, busy, onLoad, onDelete, onAdd, empty, confirmLoad = false, discards = 'changes', marks, onProduction}: {
  /** Left out where the section's own title says it. */
  title?: string;
  presets: T[];
  current?: string;
  busy: boolean;
  onLoad: (name: string) => void;
  onDelete?: (name: string) => void;
  /** Loads one on top of what is there: a + beside each. */
  onAdd?: (name: string) => void;
  empty: string;
  confirmLoad?: boolean;
  /** What a load would discard, for that question. */
  discards?: string;
  /** What to mark each preset as holding. */
  marks?: (preset: T) => PresetMark[];
  onProduction?: (name: string, on: boolean) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  return (
    <Stack gap={1}>
      {(title || onProduction) && (
        <Flex fontSize="xs" color="fg.muted" textTransform="uppercase" letterSpacing="wider">
          <Text flex="1">{title}</Text>
          {onProduction && presets.length > 0 && <Text me={onDelete ? '3.25rem' : 0}>Production</Text>}
        </Flex>
      )}
      {presets.length === 0 && <Text fontSize="sm" color="fg.muted">{empty}</Text>}
      {presets.map(preset => {
        const pending = confirmLoad && loading === preset.name;
        const held = marks?.(preset) ?? [];
        const created = preset.createdUtc ? stamp(preset.createdUtc) : '';
        const title = [preset.modifiedUtc ? `Saved ${new Date(preset.modifiedUtc).toLocaleString()}` : '',
          held.length ? `Holds ${held.map(mark => mark.label.toLowerCase()).join(', ')}` : ''].filter(Boolean).join(' · ');
        return (
          <Flex key={preset.name} gap={2} alignItems="center">
            <Button flex="1" minW={0} justifyContent="flex-start" size="sm" disabled={busy}
              variant={pending || preset.name === current ? 'solid' : 'outline'} aria-pressed={preset.name === current}
              colorPalette={pending ? 'orange' : undefined}
              title={title || undefined}
              onBlur={() => setLoading(null)}
              onClick={() => {
                if (confirmLoad && !pending) return setLoading(preset.name);
                setLoading(null);
                onLoad(preset.name);
              }}>
              {pending ? `Discard ${discards} and load ${preset.name}?` : created ? <Text as="span" truncate>{preset.name}</Text> : preset.name}
              {/* Musicality's own saves are named by it already. */}
              {!pending && created && created !== preset.name && <Text as="span" ms="auto" ps={3} fontSize="xs" opacity={0.7} flexShrink={0}>{created}</Text>}
              {!pending && held.length > 0 && (
                <Flex as="span" ms="auto" gap={2} opacity={0.6} css={{'& svg': {width: '14px', height: '14px'}}}>
                  {held.map(mark => <Box as="span" key={mark.label} role="img" aria-label={mark.label}>{mark.icon}</Box>)}
                </Flex>
              )}
            </Button>
            {onProduction && (
              <Switch size="sm" px={2} checked={!!preset.production} disabled={busy} title="Include in the production build"
                inputProps={{'aria-label': `Include ${preset.name} in the production build`}}
                onCheckedChange={event => onProduction(preset.name, event.checked)}/>
            )}
            {onAdd && (
              <Button size="sm" variant="ghost" disabled={busy} aria-label={`Add ${preset.name}`} title="Add to what is playing"
                onClick={() => onAdd(preset.name)}><LuPlus/> Add</Button>
            )}
            {onDelete && (
              <Button size="sm" variant={confirming === preset.name ? 'solid' : 'ghost'} colorPalette="red" disabled={busy}
                aria-label={`Delete ${preset.name}`}
                onBlur={() => setConfirming(null)}
                onClick={() => {
                  if (confirming !== preset.name) return setConfirming(preset.name);
                  setConfirming(null);
                  onDelete(preset.name);
                }}>{confirming === preset.name ? 'Delete?' : '×'}</Button>
            )}
          </Flex>
        );
      })}
    </Stack>
  );
}
