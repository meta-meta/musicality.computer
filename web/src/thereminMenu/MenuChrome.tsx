import {useEffect, useMemo, useState} from 'react';
import type {ReactNode} from 'react';
import type {IconType} from 'react-icons';
import {LuArrowLeft, LuChevronDown} from 'react-icons/lu';
import {Box, Button, Collapsible, Flex, Heading, Stack, Text} from '@chakra-ui/react';
import {ThereminLogo} from './ThereminLogo.tsx';
import {EditorWordmark} from './EditorWordmark.tsx';
import type {EditorTitle} from './editorLettering.ts';
import {sectionColors} from './menuStyle.ts';

// The theremin menu's look, shared with the editors it opens (the voice and space editors), so the
// three read as one place: the wordmark and a way back to the menu at the top, then framed, folding
// sections in shades of their tab's colour, each with an icon.

/**
 * A folding section: a tinted bar with the icon, title and (while folded) a summary, over a framed body.
 * Its shade is index of count in the palette (menuStyle's sectionColors).
 */
export function MenuSection({id, title, icon: Icon, palette, index = 0, count = 1, detail, summary, open, onOpenChange, children}: {
  id: string; title: string; icon: IconType; palette: string; index?: number; count?: number; detail?: ReactNode;
  summary?: string; open: boolean; onOpenChange: (id: string, open: boolean) => void; children: ReactNode;
}) {
  // Clipped only while folding or unfolding, so a sticky child (such as a pinned preview) can stick once open.
  const [unclipped, setUnclipped] = useState(open);
  useEffect(() => {
    if (!open) { setUnclipped(false); return; }
    const timer = setTimeout(() => setUnclipped(true), 400);
    return () => clearTimeout(timer);
  }, [open]);
  const {accent, tint} = useMemo(() => sectionColors(palette, index, count), [palette, index, count]);
  return (
    <Collapsible.Root open={open} onOpenChange={event => onOpenChange(id, event.open)}>
      <Box colorPalette={palette} borderWidth="1px" borderColor="border.subtle" borderInlineStartWidth="3px"
        borderInlineStartColor={accent} rounded="md" bg="bg.subtle">
        <Collapsible.Trigger asChild>
          <Flex as="button" width="100%" alignItems="center" gap={2} px={3} py={2} cursor="pointer" textAlign="left"
            bg={tint} roundedTop="md" roundedBottom={open ? 0 : 'md'}>
            <Box color={accent}><Icon/></Box>
            <Heading as="h2" size="sm" flex="1" color={accent}>{title}</Heading>
            {!open && summary && <Text as="span" fontSize="xs" color="fg.muted">{summary}</Text>}
            <Box color="fg.muted" transition="transform 0.15s" transform={open ? 'rotate(0deg)' : 'rotate(-90deg)'}>
              <LuChevronDown/>
            </Box>
          </Flex>
        </Collapsible.Trigger>
        <Collapsible.Content overflow={unclipped ? 'visible' : undefined}>
          <Stack gap={2} px={3} pb={3} pt={detail ? 0 : 1}>
            {detail && <Text fontSize="xs" color="fg.muted">{detail}</Text>}
            {children}
          </Stack>
        </Collapsible.Content>
      </Box>
    </Collapsible.Root>
  );
}

/**
 * An editor's top: the wordmark, the editor's name with its icon in its tab's accent, a Menu button
 * back to the main menu when there is one (onMenu), and anything else (children) on the right.
 */
export function EditorHeader({title, icon: Icon, palette, wordmark, detail, onMenu, children}: {
  title: string; icon: IconType; palette: string;
  /** Draw the title itself as a wordmark, in this accent, in place of the Theremin one. */
  wordmark?: {title: EditorTitle; accent: string};
  detail?: ReactNode; onMenu?: () => void; children?: ReactNode;
}) {
  const {accent} = sectionColors(palette, 0, 1);
  return (
    <Stack gap={1}>
      <Flex alignItems="center" gap={2}>
        <Heading as="h1" flex="1" lineHeight={0} py={1}>
          {wordmark ? <EditorWordmark {...wordmark}/> : <ThereminLogo/>}
        </Heading>
        {children}
        {onMenu && <Button size="xs" variant="outline" onClick={onMenu}><LuArrowLeft/> Menu</Button>}
      </Flex>
      {!wordmark && (
        <Flex alignItems="center" gap={2} color={accent}>
          <Icon/>
          <Text fontWeight="semibold">{title}</Text>
        </Flex>
      )}
      {detail && <Text fontSize="xs" color="fg.muted">{detail}</Text>}
    </Stack>
  );
}
