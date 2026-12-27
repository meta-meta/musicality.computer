import {Box, createListCollection, Portal, Select} from '@chakra-ui/react';
import {Children, Fragment, isValidElement, useMemo} from 'react';
import type {AriaAttributes, CSSProperties, ReactNode} from 'react';

type Item = {label: string; value: string; disabled?: boolean; group?: string};
type Props = AriaAttributes & {
  value: number | string;
  onValueChange: (value: string) => void;
  items?: readonly (string | Item)[];
  children?: ReactNode;
  /** Shown while value is none of the items. It is not in the list, so it cannot be chosen. */
  placeholder?: string;
  /** As wide as the longest choice, so any of them reads in full and the width never changes. */
  fitChoices?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
};

// Option children describe data only. Never mount a platform picker in a spatial WebView.
// An <optgroup label> heads its options in the list.
function options(children: ReactNode, result: Item[] = [], group?: string) {
  Children.forEach(children, child => {
    if (!isValidElement<{children?: ReactNode; value?: string | number; disabled?: boolean; label?: string}>(child)) return;
    if (child.type === Fragment) {
      options(child.props.children, result, group);
    } else if (child.type === 'optgroup') {
      options(child.props.children, result, child.props.label);
    } else if (child.type === 'option') {
      const label = Children.toArray(child.props.children).join('');
      result.push({label, value: String(child.props.value ?? label), disabled: child.props.disabled, group});
    }
  });
  return result;
}

/** Consecutive items of the same group, in order. */
function runs(items: Item[]) {
  const result: {group?: string; items: Item[]}[] = [];
  for (const item of items) {
    const last = result[result.length - 1];
    if (last && last.group === item.group) last.items.push(item);
    else result.push({group: item.group, items: [item]});
  }
  return result;
}

export function Dropdown({value, onValueChange, items, children, placeholder, fitChoices, disabled, style, className, ...aria}: Props) {
  // Prefix keys so an empty value (e.g. beginning of piece) is a selectable item.
  const collection = useMemo(() => createListCollection({
    items: items?.map(item => typeof item === 'string' ? {label: item, value: item} : item) ?? options(children),
    itemToValue: item => ':' + item.value,
    itemToString: item => item.label,
  }), [children, items]);

  const known = placeholder === undefined || collection.has(':' + value);

  return <Select.Root collection={collection} value={known ? [':' + value] : []} disabled={disabled}
    onValueChange={({items}) => { if (items[0]) onValueChange(items[0].value); }}
    size="sm" lazyMount unmountOnExit display="inline-flex" verticalAlign="middle"
    width="auto" minW={0} maxW="100%" style={style} fontSize="inherit"
    positioning={{placement: 'bottom-start', strategy: 'fixed', gutter: 4, overflowPadding: 8}}>
    <Select.Control>
      <Select.Trigger {...aria} className={className} fontSize="inherit" color="inherit" gap={2} px={2}>
        {/* The recipe caps the text at 80% of the trigger. Every choice is laid out, unseen, under the shown one to set the width. */}
        <Box display="grid" flex="1" minW={0} textAlign="start">
          <Select.ValueText truncate maxW="100%" gridArea="1 / 1" placeholder={placeholder}/>
          {fitChoices && collection.items.map(item => <Box key={item.value} aria-hidden gridArea="1 / 1" height={0} overflow="hidden" visibility="hidden" whiteSpace="nowrap">{item.label}</Box>)}
        </Box>
        <Select.Indicator flexShrink={0}/>
      </Select.Trigger>
    </Select.Control>
    <Portal>
      <Select.Positioner zIndex={2000}>
        <Select.Content width="max-content" minW="var(--reference-width)" maxW="calc(100vw - 16px)"
          maxH="min(50vh, var(--available-height))" overflowY="auto" overscrollBehavior="contain">
          {runs(collection.items).map((run, i) => {
            const entries = run.items.map(item => <Select.Item key={item.value} item={item} minH="40px" gap={3}>
              <Select.ItemText whiteSpace="normal" overflowWrap="anywhere">{item.label}</Select.ItemText>
              <Select.ItemIndicator/>
            </Select.Item>);
            return run.group === undefined ? <Fragment key={i}>{entries}</Fragment>
              : <Select.ItemGroup key={i}><Select.ItemGroupLabel color="fg.muted" fontSize="xs" fontWeight="semibold" textTransform="uppercase" letterSpacing="wider" pt={2}>{run.group}</Select.ItemGroupLabel>{entries}</Select.ItemGroup>;
          })}
        </Select.Content>
      </Select.Positioner>
    </Portal>
  </Select.Root>;
}
