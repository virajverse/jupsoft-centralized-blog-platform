import type { Category } from '../types';

export interface OrderedCategoryNode {
  category: Category;
  parent: Category | null;
  isChild: boolean;
  depth: number;
  childCount: number;
}

/**
 * Returns true when at least one category in the list belongs to a parent category.
 * Websites using only flat categories return false and retain flat UX.
 */
export function hasCategoryHierarchy(categories: Category[]): boolean {
  return categories.some((cat) => Boolean(cat.parentId));
}

/**
 * Groups child categories immediately beneath their parent category while preserving
 * flat order for sites without hierarchy and keeping orphan nodes visible.
 */
export function buildOrderedCategoryNodes(categories: Category[]): OrderedCategoryNode[] {
  if (!categories || categories.length === 0) return [];

  const byId = new Map<string, Category>();
  const childrenByParent = new Map<string, Category[]>();

  for (const cat of categories) {
    byId.set(cat.id, cat);
  }

  const roots: Category[] = [];
  for (const cat of categories) {
    if (cat.parentId && byId.has(cat.parentId) && cat.parentId !== cat.id) {
      const siblings = childrenByParent.get(cat.parentId) || [];
      siblings.push(cat);
      childrenByParent.set(cat.parentId, siblings);
    } else {
      roots.push(cat);
    }
  }

  const result: OrderedCategoryNode[] = [];
  const visited = new Set<string>();

  const visit = (cat: Category, parent: Category | null, depth: number) => {
    if (visited.has(cat.id)) return;
    visited.add(cat.id);

    const children = childrenByParent.get(cat.id) || [];
    result.push({
      category: cat,
      parent,
      isChild: parent !== null,
      depth,
      childCount: children.length,
    });

    for (const child of children) {
      visit(child, cat, depth + 1);
    }
  };

  for (const root of roots) {
    visit(root, null, 0);
  }

  // Fallback for any disconnected cycles so no category is ever hidden
  for (const cat of categories) {
    if (!visited.has(cat.id)) {
      const parent = cat.parentId ? byId.get(cat.parentId) || null : null;
      visit(cat, parent, parent ? 1 : 0);
    }
  }

  return result;
}

/**
 * Updates selected category IDs cleanly:
 * - Checking a child category auto-includes its parent chain so parent queries stay accurate.
 * - Unchecking a parent category also removes its descendant child categories.
 * - Flat categories without parents/children behave identically to single-ID toggle.
 */
export function toggleCategorySelection(
  selectedIds: string[],
  target: Category,
  checked: boolean,
  allCategories: Category[],
): string[] {
  const byId = new Map(allCategories.map((c) => [c.id, c]));

  if (checked) {
    const ancestorsToAdd: string[] = [];
    const seen = new Set<string>([target.id]);
    let cursor: Category | undefined = target;

    while (cursor?.parentId && byId.has(cursor.parentId) && !seen.has(cursor.parentId)) {
      seen.add(cursor.parentId);
      ancestorsToAdd.unshift(cursor.parentId);
      cursor = byId.get(cursor.parentId);
    }

    const next = [...selectedIds];
    for (const ancestorId of ancestorsToAdd) {
      if (!next.includes(ancestorId)) {
        next.push(ancestorId);
      }
    }
    if (!next.includes(target.id)) {
      next.push(target.id);
    }
    return next;
  }

  const idsToRemove = new Set<string>([target.id]);
  const queue: string[] = [target.id];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const cat of allCategories) {
      if (cat.parentId === currentId && !idsToRemove.has(cat.id)) {
        idsToRemove.add(cat.id);
        queue.push(cat.id);
      }
    }
  }

  return selectedIds.filter((id) => !idsToRemove.has(id));
}
