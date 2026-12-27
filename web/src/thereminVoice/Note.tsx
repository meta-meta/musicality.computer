import type {ReactNode} from 'react';
import {Text} from '@chakra-ui/react';

/** Small explaining text. */
export const Note = ({children}: {children: ReactNode}) => <Text fontSize="xs" color="fg.muted" lineHeight="1.5">{children}</Text>;
