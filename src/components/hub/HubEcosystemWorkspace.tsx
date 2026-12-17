import React, { useState } from 'react';
import {
  ExchangePlayerAsset,
  GtexPlatformState,
} from '../../domain/gtexWorldState';
import { PriceHistoryCanvasChart } from './PriceHistoryCanvasChart';
import { GtexIcon } from '../ui/GtexIcon';

interface HubEcosystemWorkspaceProps {
  worldState: GtexPlatformState;
  onBuyPlayerShares: (playerId: string, quantity: number) => { ok: boolean; error?: string };
  onRentNationalSquad: (nationName: string, rentalCostGtx: number) => { ok: boolean; error?: string };
  onSendConfidentialMessage: (recipient: string, subject: string, body: string) => void;
}

type HubSubTab = 'exchange' | 'competitions' | 'comms' | 'treasury';

const NATIONS_CATALOG = [
  { name: 'Brazil National XI', tag: 'BRA', gsi: 91, rentalGtx: 1200 },
  { name: 'Argentina National XI', tag: 'ARG', gsi: 91, rentalGtx: 1200 },
  { name: 'Nigeria Super Eagles', tag: 'NGA', gsi: 85, rentalGtx: 850 },
  { name: 'Portugal Selecao', tag: 'POR', gsi: 89, rentalGtx: 1050 },
  { name: 'France Les Bleus', tag: 'FRA', gsi: 90, rentalGtx: 1150 },
];

/**
 * Phase 9 — Full GTEX Hub Ecosystem:
 * - Player Share Exchange (1-of-1 Legends vs 200-Share Active Marquee, Zero-SVG Canvas2D price charts)
 * - Free-Entry Competitions & National-Team Squad Rental (entryFeeGtx === 0)
 * - Confidential Owner Inbox (strictly isolated from OpenAI Grounded Public Newsroom)
 * - Dual-Currency Treasury & Ledger (GTX Emerald withdrawable vs FAN Gold non-withdrawable)
 */
export const HubEcosystemWorkspace: React.FC<HubEcosystemWorkspaceProps> = ({
  worldState,
  onBuyPlayerShares,
  onRentNationalSquad,
  onSendConfidentialMessage,
}) => {
  const [subTab, setSubTab] = useState<HubSubTab>('exchange');
  const [tierFilter, setTierFilter] = useState<'all' | 'legend' | 'marquee'>('all');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(
    worldState.exchangePlayers[0].id,
  );
  const [buyQty, setBuyQty] = useState<number>(1);
  const [tradeFeedback, setTradeFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [dmRecipient, setDmRecipient] = useState('Henrik Lindqvist (Sporting Director)');
  const [dmBody, setDmBody] = useState('');

  const filteredPlayers = worldState.exchangePlayers.filter((p) => {
    if (p.realPlayerTier === 'archived_duplicate' || !p.isTradable) return false;
    if (tierFilter === 'legend') return p.realPlayerTier === 'legend';
    if (tierFilter === 'marquee') return p.realPlayerTier === 'marquee';
    return true;
  });

  const selectedPlayer: ExchangePlayerAsset =
    worldState.exchangePlayers.find((p) => p.id === selectedPlayerId) ||
    worldState.exchangePlayers[0];

  const isLegend = selectedPlayer.realPlayerTier === 'legend';
  const effectiveQty = isLegend ? 1 : Math.max(1, Math.min(buyQty, selectedPlayer.availableShares || 1));

  const handleBuy = () => {
    const res = onBuyPlayerShares(selectedPlayer.id, effectiveQty);
    if (res.ok) {
      setTradeFeedback({
        kind: 'ok',
        text: `Settled ${effectiveQty}× ${selectedPlayer.name} (${isLegend ? 'ICON · 1 OF 1 — zero share minting' : '200-share active pool'}).`,
      });
    } else {
      setTradeFeedback({ kind: 'err', text: res.error || 'Order rejected.' });
    }
  };

  const handleDmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (dmBody.trim().length < 3) return;
    onSendConfidentialMessage(dmRecipient, 'Owner Private Directive', dmBody.trim());
    setDmBody('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F2F5FA]">
            GTEX Exchange, Competitions &amp; Executive Hub
          </h1>
          <div className="text-xs text-[#9BAAC2] mt-0.5">
            1-of-1 Legend Scarcity · Free-Entry Competitions · Isolated Confidential Inbox · GTX &amp; FAN Dual-Currency Ledger
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0F1C30] border border-[#1E3250] rounded-lg self-start lg:self-auto">
          {(
            [
              ['exchange', 'Player Exchange', 'chart-line-up'],
              ['competitions', 'Competitions', 'trophy'],
              ['comms', 'Inbox & Newsroom', 'chats-circle'],
              ['treasury', 'Treasury & Ledger', 'coins'],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                subTab === id
                  ? 'bg-[#D4AF37] text-[#08111E]'
                  : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
              }`}
            >
              <GtexIcon name={icon} size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tradeFeedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            tradeFeedback.kind === 'ok'
              ? 'bg-[#0F2420] border-[#22C58B]/50 text-[#A7F3D0]'
              : 'bg-[#2A1318] border-[#E5534B]/50 text-[#FCA5A5]'
          }`}
        >
          <span>{tradeFeedback.text}</span>
          <button
            type="button"
            onClick={() => setTradeFeedback(null)}
            className="text-[#9BAAC2] hover:text-[#F2F5FA] cursor-pointer"
            aria-label="Close message"
          >
            <GtexIcon name="x" size={14} />
          </button>
        </div>
      )}

      {/* SUB-TAB 1: PLAYER SHARE EXCHANGE */}
      {subTab === 'exchange' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 gx-panel p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
                Live Player Share Market
              </h2>
              <div className="flex items-center gap-1">
                {(
                  [
                    ['all', 'All Assets'],
                    ['legend', 'ICON · 1 OF 1'],
                    ['marquee', 'Active (200 Shares)'],
                  ] as const
                ).map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTierFilter(f)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                      tierFilter === f
                        ? 'bg-[#162742] text-[#E8C766] border border-[#D4AF37]/60'
                        : 'text-[#9BAAC2] hover:text-[#F2F5FA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E3250] text-[#6B7E9B]">
                    <th className="py-2 pr-3 font-medium">Player</th>
                    <th className="py-2 px-2 font-medium">Tier / Supply</th>
                    <th className="py-2 px-2 font-medium text-right">GSI</th>
                    <th className="py-2 px-2 font-medium text-right">Avail / Total</th>
                    <th className="py-2 pl-2 font-medium text-right">Price (GTX)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlayers.map((p) => {
                    const active = p.id === selectedPlayer.id;
                    const legend = p.realPlayerTier === 'legend';
                    return (
                      <tr
                        key={p.id}
                        onClick={() => {
                          setSelectedPlayerId(p.id);
                          setBuyQty(1);
                        }}
                        className={`border-b border-[#1E3250]/60 cursor-pointer transition-colors ${
                          active ? 'bg-[#162742]' : 'hover:bg-[#0E1B2F]'
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-[#F2F5FA]">{p.name}</div>
                          <div className="text-[11px] text-[#9BAAC2]">
                            {p.position} · {p.nationality} · Age {p.age}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          {legend ? (
                            <span className="text-[11px] font-mono-tabular font-bold text-[#E8C766]">
                              ICON · 1 OF 1
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#9BAAC2]">
                              Active Marquee
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-tabular font-bold text-[#F2F5FA]">
                          {p.gsi}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-tabular text-[#CBD5E1]">
                          {p.availableShares} / {p.totalShares}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono-tabular">
                          <div className="font-semibold text-[#22C58B]">
                            {p.sharePriceGtx.toLocaleString()}
                          </div>
                          <div className="text-[10px] text-[#22C58B]">+{p.change24hPct}%</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Order Ticket & Zero-SVG Canvas2D Price Chart */}
          <div className="lg:col-span-5 gx-panel p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-mono-tabular font-bold text-[#E8C766]">
                  {isLegend ? 'ICON · 1 OF 1 LEGEND' : 'ACTIVE MARQUEE · 200-SHARE POOL'}
                </div>
                <h2 className="font-display text-2xl font-bold text-[#F2F5FA] mt-0.5">
                  {selectedPlayer.name}
                </h2>
                <div className="text-xs text-[#9BAAC2]">
                  {selectedPlayer.eraOrClub} · Source: {selectedPlayer.sourceDatabase}
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <div className="text-xs text-[#9BAAC2]">GSI Rating</div>
                <div className="font-display text-3xl font-bold text-[#E8C766] leading-none">
                  {selectedPlayer.gsi}
                </div>
              </div>
            </div>

            <PriceHistoryCanvasChart
              points={selectedPlayer.priceHistory}
              accentColor={isLegend ? '#E8C766' : '#22C58B'}
              label={selectedPlayer.name}
            />

            <div className="grid grid-cols-3 gap-2 font-mono-tabular text-xs">
              <div className="gx-well p-2.5">
                <div className="text-[#9BAAC2]">Share Price</div>
                <div className="text-sm font-bold text-[#22C58B] mt-0.5">
                  {selectedPlayer.sharePriceGtx.toLocaleString()} GTX
                </div>
              </div>
              <div className="gx-well p-2.5">
                <div className="text-[#9BAAC2]">Owned By You</div>
                <div className="text-sm font-bold text-[#F2F5FA] mt-0.5">
                  {selectedPlayer.ownedShares} / {selectedPlayer.totalShares}
                </div>
              </div>
              <div className="gx-well p-2.5">
                <div className="text-[#9BAAC2]">Market Avail</div>
                <div className="text-sm font-bold text-[#E8C766] mt-0.5">
                  {selectedPlayer.availableShares}
                </div>
              </div>
            </div>

            <div className="gx-well p-3 text-xs space-y-1">
              <div className="font-semibold text-[#9BAAC2]">Career Honours</div>
              <div className="text-[#CBD5E1]">{selectedPlayer.honours.join(' · ')}</div>
            </div>

            <div className="pt-2 border-t border-[#1E3250] space-y-3">
              {!isLegend && (
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="share-qty-input" className="text-[#9BAAC2]">
                    Order Quantity (Active Pool)
                  </label>
                  <input
                    id="share-qty-input"
                    type="number"
                    min={1}
                    max={Math.max(1, selectedPlayer.availableShares)}
                    value={buyQty}
                    onChange={(e) => setBuyQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-20 px-2.5 py-1 text-right font-mono-tabular bg-[#050B14] border border-[#1E3250] rounded text-[#F2F5FA]"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={selectedPlayer.availableShares <= 0}
                onClick={handleBuy}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-[#22C58B] hover:bg-[#34D399] disabled:opacity-40 text-[#041410] rounded-lg cursor-pointer"
              >
                {selectedPlayer.availableShares <= 0
                  ? isLegend
                    ? '1-of-1 Legend Already Held (Zero Share Minting)'
                    : 'Pool Sold Out'
                  : `Acquire ${effectiveQty} Share${effectiveQty > 1 ? 's' : ''} · ${(
                      selectedPlayer.sharePriceGtx * effectiveQty
                    ).toLocaleString()} GTX`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: FREE-ENTRY COMPETITIONS & NATIONAL-TEAM RENTAL */}
      {subTab === 'competitions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {worldState.competitions.map((comp) => (
            <div key={comp.id} className="lg:col-span-6 gx-panel p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#22C58B]">
                    FREE ENTRY (0 GTX BUY-IN) · {comp.fundingSource}
                  </div>
                  <h2 className="font-display text-2xl font-bold text-[#F2F5FA] mt-0.5">
                    {comp.name}
                  </h2>
                  <div className="text-xs text-[#9BAAC2]">{comp.divisionTier}</div>
                </div>
                <div className="text-right font-mono-tabular text-xs">
                  <div className="text-[#9BAAC2]">GTEX Prize Pool</div>
                  <div className="text-sm font-bold text-[#E8C766]">
                    {comp.prizePoolGtx.toLocaleString()} GTX
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs font-mono-tabular">
                  <thead>
                    <tr className="border-b border-[#1E3250] text-[#6B7E9B]">
                      <th className="py-1.5">#</th>
                      <th className="py-1.5">Club / Nation</th>
                      <th className="py-1.5 text-right">P</th>
                      <th className="py-1.5 text-right">GD</th>
                      <th className="py-1.5 text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comp.standings.map((row) => (
                      <tr
                        key={row.clubName}
                        className={`border-b border-[#1E3250]/50 ${
                          row.isUserClub ? 'bg-[#162742] text-[#E8C766] font-semibold' : 'text-[#CBD5E1]'
                        }`}
                      >
                        <td className="py-2">{row.rank}</td>
                        <td className="py-2 font-sans">{row.clubName}</td>
                        <td className="py-2 text-right">{row.played}</td>
                        <td className="py-2 text-right">{row.gd > 0 ? `+${row.gd}` : row.gd}</td>
                        <td className="py-2 text-right font-bold">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {comp.kind === 'national' && (
                <div className="pt-3 border-t border-[#1E3250] space-y-2.5">
                  <div className="text-xs text-[#9BAAC2]">
                    Entering the GTEX Nations Cup is strictly free (0 GTX). Rent a national squad below to compete:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {NATIONS_CATALOG.map((nation) => (
                      <button
                        key={nation.tag}
                        type="button"
                        onClick={() => {
                          const res = onRentNationalSquad(nation.name, nation.rentalGtx);
                          setTradeFeedback(
                            res.ok
                              ? {
                                  kind: 'ok',
                                  text: `Rented ${nation.name} for ${nation.rentalGtx.toLocaleString()} GTX (Competition Entry Fee: 0 GTX).`,
                                }
                              : { kind: 'err', text: res.error || 'Rental failed.' },
                          );
                        }}
                        className="p-2.5 text-left gx-well hover:border-[#D4AF37] cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-semibold text-[#F2F5FA]">{nation.name}</div>
                          <div className="text-[11px] text-[#9BAAC2]">Avg GSI {nation.gsi}</div>
                        </div>
                        <span className="font-mono-tabular text-xs font-semibold text-[#E8C766]">
                          {nation.rentalGtx} GTX
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* SUB-TAB 3: CONFIDENTIAL INBOX VS PUBLIC NEWSROOM */}
      {subTab === 'comms' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Private Confidential Inbox */}
          <div className="lg:col-span-6 gx-panel p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
                  Confidential Owner Inbox &amp; Staff DMs
                </h2>
                <div className="text-xs text-[#9BAAC2]">
                  Private communications — strictly isolated from Public Newsroom
                </div>
              </div>
              <span className="text-xs text-[#22C58B] font-semibold flex items-center gap-1">
                <GtexIcon name="lock-simple" weight="fill" size={13} />
                <span>Private</span>
              </span>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {worldState.inbox.map((msg) => (
                <div key={msg.id} className="gx-well p-3 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#E8C766]">
                      {msg.sender} · {msg.role}
                    </span>
                    <span className="text-[11px] text-[#6B7E9B]">{msg.timestamp}</span>
                  </div>
                  <div className="text-xs font-semibold text-[#F2F5FA]">{msg.subject}</div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">{msg.body}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handleDmSubmit} className="pt-3 border-t border-[#1E3250] space-y-2">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Message recipient"
                  value={dmRecipient}
                  onChange={(e) => setDmRecipient(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-[#050B14] border border-[#1E3250] rounded text-[#F2F5FA]"
                >
                  <option>Henrik Lindqvist (Sporting Director)</option>
                  <option>Stefan Kovac (First-Team Manager)</option>
                  <option>Diogo Vasconcelos (Head of Youth Dev)</option>
                </select>
                <input
                  type="text"
                  value={dmBody}
                  onChange={(e) => setDmBody(e.target.value)}
                  placeholder="Send confidential boardroom directive..."
                  aria-label="Confidential message body"
                  className="flex-1 px-3 py-1.5 text-xs bg-[#050B14] border border-[#1E3250] rounded text-[#F2F5FA] placeholder-[#6B7E9B]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 text-xs font-semibold bg-[#D4AF37] text-[#08111E] rounded cursor-pointer whitespace-nowrap"
                >
                  Send DM
                </button>
              </div>
            </form>
          </div>

          {/* Public Newsroom (OpenAI Grounded Editorial Only) */}
          <div className="lg:col-span-6 gx-panel p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
                  GTEX Public Newsroom
                </h2>
                <div className="text-xs text-[#9BAAC2]">
                  Grounded exclusively in verified match, market &amp; club receipts (OpenAI Editorial)
                </div>
              </div>
              <GtexIcon name="newspaper" size={18} className="text-[#D4AF37]" />
            </div>

            <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
              {worldState.newsroom.map((article) => (
                <article key={article.id} className="gx-well p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-[#9BAAC2]">
                    <span className="font-semibold text-[#D4AF37]">{article.category}</span>
                    <span>{article.publishedAt}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#F2F5FA] leading-snug">
                    {article.headline}
                  </h3>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">{article.summary}</p>
                  <div className="pt-1 flex items-center justify-between text-[10px] font-mono-tabular text-[#6B7E9B]">
                    <span>{article.providerBadge}</span>
                    <span>Fact Receipt: {article.verifiedFactReceiptId}</span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: DUAL CURRENCY TREASURY & LEDGER */}
      {subTab === 'treasury' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono-tabular">
            <div className="gx-panel p-5">
              <div className="text-xs text-[#9BAAC2]">GTX Balance (Withdrawable · Emerald)</div>
              <div className="font-display text-3xl font-bold text-[#22C58B] mt-1">
                {worldState.gtxBalance.toLocaleString()} GTX
              </div>
              <div className="text-xs text-[#6B7E9B] mt-1">
                ≈ ₦{(worldState.gtxBalance * worldState.ngnPerGtx).toLocaleString()} NGN
              </div>
            </div>
            <div className="gx-panel p-5">
              <div className="text-xs text-[#9BAAC2]">FAN Balance (Non-Withdrawable · Gold)</div>
              <div className="font-display text-3xl font-bold text-[#E8C766] mt-1">
                {worldState.fanBalance.toLocaleString()} FAN
              </div>
              <div className="text-xs text-[#6B7E9B] mt-1">
                Used for staff payroll, academy drills &amp; operational upkeep
              </div>
            </div>
            <div className="gx-panel p-5">
              <div className="text-xs text-[#9BAAC2]">Recorded Match History</div>
              <div className="font-display text-3xl font-bold text-[#F2F5FA] mt-1">
                {worldState.matchHistory.length} Matches
              </div>
              <div className="text-xs text-[#6B7E9B] mt-1">
                Latest: {worldState.matchHistory[0]?.homeClub} {worldState.matchHistory[0]?.homeGoals}–
                {worldState.matchHistory[0]?.awayGoals} {worldState.matchHistory[0]?.awayClub}
              </div>
            </div>
          </div>

          <div className="gx-panel p-5 space-y-3">
            <h2 className="font-display text-xl font-bold text-[#F2F5FA]">
              Institutional Treasury Ledger
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E3250] text-[#6B7E9B]">
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 px-2">Type</th>
                    <th className="py-2 px-2">Description</th>
                    <th className="py-2 pl-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {worldState.ledger.map((entry) => (
                    <tr key={entry.id} className="border-b border-[#1E3250]/50">
                      <td className="py-2.5 pr-3 font-mono-tabular text-[#9BAAC2] whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="py-2.5 px-2 font-mono-tabular text-[#CBD5E1] whitespace-nowrap">
                        {entry.type}
                      </td>
                      <td className="py-2.5 px-2 text-[#F2F5FA]">{entry.description}</td>
                      <td
                        className={`py-2.5 pl-2 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                          entry.amount >= 0
                            ? 'text-[#22C58B]'
                            : entry.currency === 'GTX'
                              ? 'text-[#FCA5A5]'
                              : 'text-[#E8C766]'
                        }`}
                      >
                        {entry.amount >= 0 ? '+' : ''}
                        {entry.amount.toLocaleString()} {entry.currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
