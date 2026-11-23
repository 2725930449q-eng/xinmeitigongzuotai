export type DocBlockType = 'heading' | 'paragraph' | 'table' | 'list';

export interface DocHeadingBlock {
  id: string;
  type: 'heading';
  level: 1 | 2 | 3;
  text: string;
}

export interface DocParagraphBlock {
  id: string;
  type: 'paragraph';
  text: string;
}

export interface DocTableBlock {
  id: string;
  type: 'table';
  header: string[];
  rows: string[][];
}

export interface DocListBlock {
  id: string;
  type: 'list';
  ordered: boolean;
  items: string[];
}

export type DocBlock =
  | DocHeadingBlock
  | DocParagraphBlock
  | DocTableBlock
  | DocListBlock;
