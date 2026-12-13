import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';

const STEP = 34; // 32px 按钮 + 2px 间距
const VIEW_HEIGHT = 320;
const BUFFER = 5;

/** 只挂载可见的按钮和前后各几行，让 Tab 焦点能自然移到下一屏。 */
export function objectListRange(count: number, scrollTop: number) {
  const top = Math.max(0, Math.min(scrollTop, count * STEP - VIEW_HEIGHT));
  return {
    start: Math.max(0, Math.floor(top / STEP) - BUFFER),
    end: Math.min(count, Math.ceil((top + VIEW_HEIGHT) / STEP) + BUFFER),
  };
}

interface Props {
  count: number;
  selectedIndex: number;
  empty: string;
  children: (index: number) => ReactElement;
}

/** 建造、绘画、编程共用的物体列表，滚动只刷新列表自身。 */
export function ObjectList({ count, selectedIndex, empty, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const { start, end } = objectListRange(count, scrollTop);

  // 从 3D 视口选中物体或切换模式时，保证对应按钮在列表内可见。
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || selectedIndex < 0) return;
    const top = selectedIndex * STEP;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + STEP > list.scrollTop + list.clientHeight) list.scrollTop = top + STEP - list.clientHeight;
    setScrollTop(list.scrollTop);
  }, [selectedIndex]);

  return (
    <div className="tree" ref={ref} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
      {!count ? <div className="empty-tip">{empty}</div> : (
        <div className="tree-window" role="list" style={{ height: count * STEP }}>
          {Array.from({ length: end - start }, (_, offset) => {
            const index = start + offset;
            const item = children(index);
            return (
              <div key={item.key} role="listitem" aria-posinset={index + 1} aria-setsize={count} style={{ top: index * STEP }}>
                {item}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
