import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { useTheme } from '../../contexts/ThemeContext.jsx';
import { monthLabel, formatCurrency } from '../../utils/formatters.js';

export default function OsPorMesChart({ data = [] }) {
  const { isDark } = useTheme();
  const tickColor = isDark ? '#94A3B8' : '#64748B';
  const chartData = data.map((item) => ({
    ...item,
    label: monthLabel(item.mes),
  }));

  if (!chartData.length) {
    return <div className="flex h-64 items-center justify-center text-sm text-ink-500">Sem dados de atendimentos nos últimos 6 meses.</div>;
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? 'rgba(148,163,184,0.18)' : '#E2E8F0'} vertical={false} />
          <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis allowDecimals={false} tick={{ fill: tickColor, fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: isDark ? 'rgba(96,165,250,0.12)' : 'rgba(37,99,235,0.06)' }}
            contentStyle={{
              borderRadius: 12,
              border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#E2E8F0'}`,
              background: isDark ? '#0B192C' : '#FFFFFF',
              color: isDark ? '#E2E8F0' : '#0F172A',
              boxShadow: '0 8px 24px rgba(15,23,42,.08)',
            }}
            itemStyle={{ color: isDark ? '#E2E8F0' : '#0F172A' }}
            labelStyle={{ color: isDark ? '#CBD5E1' : '#334155' }}
            formatter={(value, name) => [name === 'faturamento' ? formatCurrency(value) : value, name === 'faturamento' ? 'Faturamento' : name === 'concluidas' ? 'Concluídas' : 'Atendimentos']}
          />
          <Legend
            wrapperStyle={{ fontSize: 12 }}
            formatter={(value) => <span style={{ color: isDark ? '#CBD5E1' : '#334155' }}>{value}</span>}
          />
          <Bar dataKey="total" name="Atendimentos" fill="#1E56A0" radius={[6, 6, 0, 0]} maxBarSize={38} />
          <Bar dataKey="concluidas" name="Concluídas" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={38} opacity={0.45} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
