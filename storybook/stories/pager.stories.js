import { uiCard, uiPager } from '../../web/ui.js';

export default {
  title: 'Components/Pager',
  args: { count: 12, size: 5 },
  render: ({ count, size }) => {
    const list = document.createElement('div');
    uiPager.reset('story');
    const items = Array.from({ length: count }, (_, i) => `Élément ${i + 1}`);
    list.append(...uiPager(items, { key: 'story', size, render: (item) => uiCard([item]) }));
    return list;
  },
};

export const Short = {};
export const Windowed = { args: { count: 3000, size: 50 } };
