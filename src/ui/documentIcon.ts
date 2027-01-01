/** The icon of each kind of document, wherever one is listed. */
import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faAlignLeft } from '@fortawesome/free-solid-svg-icons/faAlignLeft';
import { faAt } from '@fortawesome/free-solid-svg-icons/faAt';
import { faComment } from '@fortawesome/free-solid-svg-icons/faComment';
import { faEnvelope } from '@fortawesome/free-solid-svg-icons/faEnvelope';
import { faFileLines } from '@fortawesome/free-solid-svg-icons/faFileLines';
import { faPalette } from '@fortawesome/free-solid-svg-icons/faPalette';
import type { List } from '../cv/library.ts';
import type { Slot } from '../jobs/proposals.ts';

export const DOCUMENT_ICON: Record<List | Slot, IconDefinition> = { cv: faFileLines, letter: faEnvelope, text: faAlignLeft, email: faAt, dm: faComment, layout: faPalette };
