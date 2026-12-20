import {Button, Group} from '@chakra-ui/react';
import {MODELS} from './model.ts';
import type {ModelId} from './model.ts';

/**
 * The space's model as one row of joined buttons, the chosen one solid, each as wide as its label
 * needs and the label wrapping where the row is narrow:
 * in the space editor and the menu's Space presets.
 */
export function ModelPicker({value, onChange}: {value: ModelId; onChange: (model: ModelId) => void}) {
  return (
    <Group attached w="full" alignItems="stretch" role="radiogroup" aria-label="Model">
      {MODELS.map(model => (
        <Button key={model.id} size="sm" flex="auto" px={2} h="auto" minH={8} py={1} whiteSpace="normal" lineHeight="short" variant={value === model.id ? 'solid' : 'outline'}
          role="radio" aria-checked={value === model.id} onClick={() => onChange(model.id)}>{model.label}</Button>
      ))}
    </Group>
  );
}
