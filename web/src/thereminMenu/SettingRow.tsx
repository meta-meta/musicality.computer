import type {ReactNode} from 'react';
import {Box, Flex, Text} from '@chakra-ui/react';
import {Switch} from '../components/chakra-ui/switch.tsx';
import {WithButtons} from './ControllerButton.tsx';

/** A bordered row: what a setting is and does on the left, its control on the right. A detail may name controller buttons as [A], [Y] and so on. */
export function SettingRow({label, detail, children}: {label: string; detail?: string; children: ReactNode}) {
  return (
    <Flex gap={2} alignItems="center" borderWidth="1px" borderRadius="md" px={3} py={2} bg="bg">
      <Box flex="1">
        <Text>{label}</Text>
        {detail && <Text fontSize="xs" color="fg.muted"><WithButtons text={detail}/></Text>}
      </Box>
      {children}
    </Flex>
  );
}

export function ToggleRow({label, detail, checked, disabled, onChange}: {
  label: string; detail?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <SettingRow label={label} detail={detail}>
      <Switch size="md" checked={checked} disabled={disabled} aria-label={label}
        onCheckedChange={event => onChange(event.checked)}/>
    </SettingRow>
  );
}
