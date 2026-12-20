import {useState} from 'react';
import {Button, Flex, Stack, Text} from '@chakra-ui/react';

type Listed = {name: string; modifiedUtc?: string};

/**
 * A titled list of presets, as the theremin menu and the voice editor show them: one button per
 * preset (the loaded one solid) and, where presets can be deleted, a × beside each that asks once.
 * With confirmLoad (set while there are unsaved changes), a first press asks before discarding them.
 */
export function PresetList({title, presets, current, busy, onLoad, onDelete, empty, confirmLoad = false}: {
  title: string;
  presets: Listed[];
  current?: string;
  busy: boolean;
  onLoad: (name: string) => void;
  onDelete?: (name: string) => void;
  empty: string;
  confirmLoad?: boolean;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  return (
    <Stack gap={1}>
      <Text fontSize="xs" color="fg.muted" textTransform="uppercase" letterSpacing="wider">{title}</Text>
      {presets.length === 0 && <Text fontSize="sm" color="fg.muted">{empty}</Text>}
      {presets.map(preset => {
        const pending = loading === preset.name;
        return (
          <Flex key={preset.name} gap={2} alignItems="center">
            <Button flex="1" justifyContent="flex-start" size="sm" disabled={busy}
              variant={pending || preset.name === current ? 'solid' : 'outline'} aria-pressed={preset.name === current}
              colorPalette={pending ? 'orange' : undefined}
              title={preset.modifiedUtc ? `Saved ${new Date(preset.modifiedUtc).toLocaleString()}` : undefined}
              onBlur={() => setLoading(null)}
              onClick={() => {
                if (confirmLoad && !pending) return setLoading(preset.name);
                setLoading(null);
                onLoad(preset.name);
              }}>{pending ? `Discard changes and load ${preset.name}?` : preset.name}</Button>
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
