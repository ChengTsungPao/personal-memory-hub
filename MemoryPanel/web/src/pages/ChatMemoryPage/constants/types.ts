import type { ChatMemoryLayerItem } from '@/lib/teamApi';
export type { ScopeTab } from '@/lib/asset-common';

export type MemoryLayer = 'L0' | 'L1' | 'L2' | 'L3';

export type LayerTone = 'default' | 'brand' | 'success' | 'warning';

export interface LayerMeta {
  id: MemoryLayer;
  label: string;
  short: string;
  desc: string;
  tone: LayerTone;
}

export interface AtomicItem {
  id: string;
  title: string;
  body: string;
  refs?: string[];
  tags?: string[];
  /** 条目创建/记录时间（ISO8601），仅展示，不参与排序 */
  created_at?: string;
  /** L2 only: 超过 30 天没被 agent 读取、也没被 pipeline 更新 */
  expired?: boolean;
  last_used_at?: string;
  /** 寫出這條記憶的模型（L1 / L2），未知時不帶 */
  model?: string;
  /** "inferred"：模型是事後依部署紀錄推斷補上的，不是寫入時記錄的 */
  model_source?: string;
}

export interface MemoryBlock {
  id: string;
  title: string;
  summary?: string;
  tags: string[];
  updated_at_ms: number;
  agent_id?: string;
  uploaded_by_user_id: string;
  scope?: 'team' | 'private';
  layer_counts: { L0_messages: number; L1: number; L2: number; L3: number };
  bound_agent_count?: number;
  /** session 记忆块：自己的名称与所属 repo（其他记忆塊沒有） */
  name?: string;
  repos?: Array<{ name: string; hash: string; url?: string }>;
  /** session 记忆块：已隐藏（对话太少又闲置，或 owner 手动隐藏） */
  hidden?: boolean;
  layers: {
    L0: ChatMemoryLayerItem[];
    L1: AtomicItem[];
    L2: AtomicItem[];
    L3: AtomicItem[];
  };
  layerCounts: Partial<Record<MemoryLayer, number>>;
  /** L0 在当前时间筛选下是否已加载到最早（「加载更早」无新增数据时置位，用于隐藏入口） */
  l0Ended?: boolean;
}

export interface AgentOption {
  agent_id: string;
  name: string;
}
