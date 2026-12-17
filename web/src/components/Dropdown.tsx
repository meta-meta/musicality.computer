import {createListCollection, Portal, Select} from '@chakra-ui/react';
import {Children, Fragment, isValidElement, useMemo} from 'react';
import type {AriaAttributes, CSSProperties, ReactNode} from 'react';

type Item = {label: string; value: string; disabled?: boolean};
type Props = AriaAttributes & {
  value: number | string;
  onValueChange: (value: string) => void;
  items?: readonly (string | Item)[];
  children?: ReactNode;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
};

// Option children describe data only. Never mount a platform picker in a spatial WebView.
function options(children: ReactNode, result: Item[] = []) {
  Children.forEach(children, child => {
    if (!isValidElement<{children?: ReactNode; value?: string | number; disabled?: boolean}>(child)) return;
    if (child.type === Fragment) {
      options(child.props.children, result);
    } else if (child.type === 'option') {
      const label = Children.toArray(child.props.children).join('');
      result.push({label, value: String(child.props.value ?? label), disabled: child.props.disabled});
    }
  });
  return result;
}

export function Dropdown({value, onValueChange, items, children, disabled, style, className, ...aria}: Props) {
  // Prefix keys so an empty value (e.g. beginning of piece) is a selectable item.
  const collection = useMemo(() => createListCollection({
    items: items?.map(item => typeof item === 'string' ? {label: item, value: item} : item) ?? options(children),
    itemToValue: item => ':' + item.value,
    itemToString: item => item.label,
  }), [children, items]);

  return <Select.Root collection={collection} value={[':' + value]} disabled={disabled}
    onValueChange={({items}) => { if (items[0]) onValueChange(items[0].value); }}
    size="sm" lazyMount unmountOnExit display="inline-flex" verticalAlign="middle"
    width="auto" minW={0} maxW="100%" style={style} fontSize="inherit"
    positioning={{placement: 'bottom-start', strategy: 'fixed', gutter: 4, overflowPadding: 8}}>
    <Select.Control>
      <Select.Trigger {...aria} className={className} fontSize="inherit" color="inherit" gap={2} px={2}>
        <Select.ValueText truncate/>
        <Select.Indicator flexShrink={0}/>
      </Select.Trigger>
    </Select.Control>
    <Portal>
      <Select.Positioner zIndex={2000}>
        <Select.Content width="max-content" minW="var(--reference-width)" maxW="calc(100vw - 16px)"
          maxH="min(50vh, var(--available-height))" overflowY="auto" overscrollBehavior="contain">
          {collection.items.map(item => <Select.Item key={item.value} item={item} minH="40px" gap={3}>
            <Select.ItemText whiteSpace="normal" overflowWrap="anywhere">{item.label}</Select.ItemText>
            <Select.ItemIndicator/>
          </Select.Item>)}
        </Select.Content>
      </Select.Positioner>
    </Portal>
  </Select.Root>;
}
