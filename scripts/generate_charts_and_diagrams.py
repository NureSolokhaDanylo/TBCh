#!/usr/bin/env python3
import json
from pathlib import Path
import matplotlib.pyplot as plt
import matplotlib.patches as patches
import numpy as np

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = BASE_DIR / "data" / "gas_metrics.json"
FIG_DIR = BASE_DIR / "docs" / "figures"
DIAG_DIR = BASE_DIR / "docs" / "diagrams"


def plot_gas_by_function(metrics: dict) -> Path:
    funcs = metrics["functions"]
    contract_map = {
        "issueOffer": ("PersonalOffers", "#E65100"),
        "recordSnapshot": ("PersonalOffers", "#E65100"),
        "claimOffer": ("PersonalOffers", "#E65100"),
        "setOracleAddress": ("PersonalOffers", "#E65100"),
        "registerModelVersion": ("PersonalOffers", "#E65100"),
        "expireOffer": ("PersonalOffers", "#E65100"),
        "cancelOffer": ("PersonalOffers", "#E65100"),
        "pause": ("PersonalOffers", "#E65100"),
        "unpause": ("PersonalOffers", "#E65100"),
        "rewardCustomer": ("PartnerRegistry", "#1A73E8"),
        "redeemPoints": ("PartnerRegistry", "#1A73E8"),
        "registerPartner": ("PartnerRegistry", "#1A73E8"),
        "settleDebt": ("PartnerRegistry", "#1A73E8"),
        "deactivatePartner": ("PartnerRegistry", "#1A73E8"),
        "reactivatePartner": ("PartnerRegistry", "#1A73E8"),
        "setRegistryAddress": ("LoyaltyToken", "#7B1FA2"),
        "setOffersAddress": ("LoyaltyToken", "#7B1FA2"),
        "burnExpired": ("LoyaltyToken", "#7B1FA2"),
    }

    sorted_items = sorted(funcs.items(), key=lambda kv: kv[1], reverse=True)
    names = [k for k, _ in sorted_items]
    values = [v for _, v in sorted_items]
    colors = [contract_map[k][1] for k in names]

    plt.rcParams["font.sans-serif"] = ["Arial", "DejaVu Sans"]
    fig, ax = plt.subplots(figsize=(11, 7), dpi=300)

    y_pos = np.arange(len(names))
    bars = ax.barh(y_pos, values, color=colors, edgecolor="#202124", linewidth=0.6, height=0.72)
    ax.invert_yaxis()

    for bar, val in zip(bars, values):
        ax.text(
            val + 1600,
            bar.get_y() + bar.get_height() / 2,
            f"{val:,} gas".replace(",", " "),
            va="center",
            ha="left",
            fontsize=9,
            fontweight="bold",
            color="#202124",
        )

    ax.set_yticks(y_pos)
    ax.set_yticklabels([f"{n}()" for n in names], fontsize=9.5, family="monospace")
    ax.set_xlabel("Витрати газу (одиниць gas, EVM Paris, Solidity 0.8.24)", fontsize=10.5, fontweight="bold")
    ax.set_title(
        "Рисунок 2.3 - Витрати газу за всіма функціями зміни стану смартконтрактів",
        fontsize=12,
        fontweight="bold",
        pad=14,
    )
    ax.set_xlim(0, max(values) * 1.18)
    ax.grid(axis="x", linestyle="--", alpha=0.45)
    ax.set_axisbelow(True)

    legend_handles = [
        patches.Patch(color="#E65100", label="PersonalOffers.sol"),
        patches.Patch(color="#1A73E8", label="PartnerRegistry.sol"),
        patches.Patch(color="#7B1FA2", label="LoyaltyToken.sol"),
    ]
    ax.legend(handles=legend_handles, loc="lower right", frameon=True, fontsize=9.5)

    out_path = FIG_DIR / "рис_2_3_газ_по_функціях.png"
    fig.tight_layout()
    fig.savefig(out_path, dpi=300)
    plt.close(fig)
    return out_path


def plot_before_after_optimization(metrics: dict) -> Path:
    comp = metrics["comparison"][:5]
    labels = [
        "issueOffer()\n[Упакування Offer]",
        "registerPartner()\n[Упакування Partner]",
        "rewardCustomer()\n[immutable + uint96]",
        "redeemPoints()\n[immutable + unchecked]",
        "claimOffer()\n[enum + immutable]",
    ]
    base_vals = [row["baseline"] for row in comp]
    opt_vals = [row["optimized"] for row in comp]
    pcts = [row["savedPct"] for row in comp]

    fig, ax = plt.subplots(figsize=(10.5, 5.8), dpi=300)
    x = np.arange(len(labels))
    width = 0.36

    b1 = ax.bar(x - width / 2, base_vals, width, label="До оптимізації (Baseline)", color="#BDBDBD", edgecolor="#424242")
    b2 = ax.bar(x + width / 2, opt_vals, width, label="Після оптимізації (Optimized)", color="#137333", edgecolor="#0D652D")

    for bar in b1:
        h = int(bar.get_height())
        ax.text(bar.get_x() + bar.get_width() / 2, h + 3500, f"{h:,}".replace(",", " "), ha="center", va="bottom", fontsize=8.5, color="#424242")

    for bar, pct in zip(b2, pcts):
        h = int(bar.get_height())
        ax.text(
            bar.get_x() + bar.get_width() / 2,
            h + 3500,
            f"{h:,}\n(-{pct:.1f}%)".replace(",", " "),
            ha="center",
            va="bottom",
            fontsize=8.5,
            fontweight="bold",
            color="#0D652D",
        )

    ax.set_xticks(x)
    ax.set_xticklabels(labels, fontsize=9.5)
    ax.set_ylabel("Витрати газу (gas)", fontsize=10.5, fontweight="bold")
    ax.set_title(
        "Рисунок 2.4 - Порівняння витрат газу до та після оптимізації смартконтрактів",
        fontsize=12,
        fontweight="bold",
        pad=14,
    )
    ax.set_ylim(0, max(base_vals) * 1.18)
    ax.grid(axis="y", linestyle="--", alpha=0.45)
    ax.set_axisbelow(True)
    ax.legend(loc="upper right", frameon=True, fontsize=10)

    out_path = FIG_DIR / "рис_2_4_порівняння_оптимізацій_газу.png"
    fig.tight_layout()
    fig.savefig(out_path, dpi=300)
    plt.close(fig)
    return out_path


def render_class_diagram_png() -> Path:
    fig, ax = plt.subplots(figsize=(16.2, 8.0), dpi=300)
    ax.set_xlim(0, 16.2)
    ax.set_ylim(0, 8.0)
    ax.axis("off")

    ax.text(
        8.1,
        7.6,
        "Рисунок 2.1 - Оновлена діаграма класів смартконтрактів (ЛР 2)",
        ha="center",
        va="center",
        fontsize=13,
        fontweight="bold",
        color="#202124",
    )

    boxes = [
        {
            "x": 0.25,
            "y": 1.4,
            "w": 4.10,
            "h": 5.7,
            "header": "«Clearing & Partner Registry»\nPartnerRegistry\n(Ownable, Pausable, ReentrancyGuard)",
            "fc": "#E8F0FE",
            "ec": "#1A73E8",
            "hc": "#D2E3FC",
            "attrs": [
                "+ loyaltyToken: ILoyaltyToken [immutable]",
                "+ partnerNames: mapping(addr => string)",
                "+ debtToPartner: mapping(addr => mapping)",
                "- _partners: mapping(addr => Partner)",
                "«struct» Partner (1 slot = 208 bits):",
                "  bool isActive; bool exists;",
                "  uint96 totalMinted; uint96 totalRedeemed;",
            ],
            "ops": [
                "+ registerPartner(partner, name)",
                "+ deactivatePartner(partner)",
                "+ reactivatePartner(partner)",
                "+ rewardCustomer(customer, amount): uint256",
                "+ redeemPoints(customer, issuer, pts)",
                "+ settleDebt(creditor, amount)",
                "+ pause() / + unpause()",
                "+ isActivePartner(partner): bool [view]",
            ],
        },
        {
            "x": 5.95,
            "y": 1.4,
            "w": 4.35,
            "h": 5.7,
            "header": "«Retention FSM & Oracle Anchor»\nPersonalOffers\n(Ownable, Pausable, ReentrancyGuard)",
            "fc": "#FFF3E0",
            "ec": "#E65100",
            "hc": "#FFE0B2",
            "attrs": [
                "+ loyaltyToken: ILoyaltyToken [immutable]",
                "+ partnerRegistry: IPartnerRegistry [immutable]",
                "+ oracleAddress: address",
                "+ activeModelVersion: bytes32",
                "+ approvedModelVersions: mapping(bytes32=>bool)",
                "+ snapshots: mapping(uint256=>SnapshotRecord)",
                "«struct» Offer (3 slots): uint96 bonusPoints;",
                "  uint40 issuedAt, expiresAt; uint16 churnBps;",
                "  OfferStatus status; uint56 id; bytes32 ver, hash;",
            ],
            "ops": [
                "+ recordSnapshot(batchId, hash, count, uri)",
                "+ verifySnapshotIntegrity(id, hash): bool",
                "+ issueOffer(cust, bonus, days, bps, ver, hash)",
                "+ claimOffer(customer) / + expireOffer(cust)",
                "+ cancelOffer(customer) / + setOracleAddress()",
                "+ registerModelVersion(ver) / + pause()",
            ],
        },
        {
            "x": 11.75,
            "y": 1.4,
            "w": 4.15,
            "h": 5.7,
            "header": "«ERC-20 Loyalty Point»\nLoyaltyToken (LPT)\n(ERC20, Ownable, Pausable)",
            "fc": "#F3E8FD",
            "ec": "#7B1FA2",
            "hc": "#E1BEE7",
            "attrs": [
                '+ name: string = "Coalition Loyalty Point"',
                '+ symbol: string = "LPT", decimals = 18',
                "+ registryContract: address",
                "+ offersContract: address",
                "+ oracleAddress: address",
                "- _balances: mapping(addr => uint256)",
            ],
            "ops": [
                "+ setRegistryAddress(newRegistry)",
                "+ setOffersAddress(newOffers)",
                "+ setOracleAddress(newOracle)",
                "+ mint(to, amount, initiator)",
                "+ burnFromCustomer(from, amount, reason)",
                "+ burnExpired(from, amount)",
                "+ pause() / + unpause()",
            ],
        },
    ]

    for b in boxes:
        rect = patches.FancyBboxPatch(
            (b["x"], b["y"]),
            b["w"],
            b["h"],
            boxstyle="round,pad=0.02,rounding_size=0.08",
            facecolor=b["fc"],
            edgecolor=b["ec"],
            linewidth=1.8,
        )
        ax.add_patch(rect)
        h_height = 0.95
        h_rect = patches.FancyBboxPatch(
            (b["x"], b["y"] + b["h"] - h_height),
            b["w"],
            h_height,
            boxstyle="round,pad=0.02,rounding_size=0.08",
            facecolor=b["hc"],
            edgecolor=b["ec"],
            linewidth=1.5,
        )
        ax.add_patch(h_rect)
        ax.text(
            b["x"] + b["w"] / 2,
            b["y"] + b["h"] - h_height / 2,
            b["header"],
            ha="center",
            va="center",
            fontsize=8.8,
            fontweight="bold",
            color="#202124",
        )

        y_cur = b["y"] + b["h"] - h_height - 0.22
        for line in b["attrs"]:
            ax.text(b["x"] + 0.12, y_cur, line, ha="left", va="top", fontsize=7.6, family="monospace", color="#202124")
            y_cur -= 0.26

        sep_y = y_cur - 0.06
        ax.plot([b["x"], b["x"] + b["w"]], [sep_y, sep_y], color=b["ec"], linewidth=1.2)
        y_cur = sep_y - 0.16

        for line in b["ops"]:
            ax.text(b["x"] + 0.12, y_cur, line, ha="left", va="top", fontsize=7.6, family="monospace", color="#111111")
            y_cur -= 0.27

    ax.annotate(
        "",
        xy=(4.42, 4.25),
        xytext=(5.88, 4.25),
        arrowprops=dict(arrowstyle="->", lw=1.8, ls="--", color="#1A73E8"),
    )
    ax.text(
        5.15,
        4.55,
        "isActivePartner()",
        ha="center",
        fontsize=7.6,
        color="#174EA6",
        fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.14", facecolor="white", edgecolor="#1A73E8"),
    )

    ax.annotate(
        "",
        xy=(11.68, 4.25),
        xytext=(10.38, 4.25),
        arrowprops=dict(arrowstyle="->", lw=1.8, ls="--", color="#E65100"),
    )
    ax.text(
        11.03,
        4.55,
        "mint(bonus)",
        ha="center",
        fontsize=7.6,
        color="#BF360C",
        fontweight="bold",
        bbox=dict(boxstyle="round,pad=0.14", facecolor="white", edgecolor="#E65100"),
    )

    ax.plot([2.30, 2.30, 13.82, 13.82], [1.38, 0.72, 0.72, 1.36], ls="--", lw=1.6, color="#7B1FA2")
    ax.annotate("", xy=(13.82, 1.40), xytext=(13.82, 1.25), arrowprops=dict(arrowstyle="->", lw=1.6, color="#7B1FA2"))
    ax.text(
        8.06,
        0.82,
        "«calls» ILoyaltyToken.mint() та burnFromCustomer() [onlyRegistryOrOffers]",
        ha="center",
        fontsize=8.5,
        fontweight="bold",
        color="#4A148C",
        bbox=dict(boxstyle="round,pad=0.2", facecolor="white", edgecolor="#7B1FA2"),
    )

    out_path = FIG_DIR / "рис_2_1_оновлена_діаграма_класів.png"
    fig.tight_layout()
    fig.savefig(out_path, dpi=300)
    plt.close(fig)
    return out_path


def render_state_diagram_png() -> Path:
    fig, ax = plt.subplots(figsize=(12.5, 6.4), dpi=300)
    ax.set_xlim(0, 12.5)
    ax.set_ylim(0, 6.4)
    ax.axis("off")

    ax.text(
        6.25,
        6.05,
        "Рисунок 2.2 - Діаграма скінченного автомата сутності Offer у PersonalOffers.sol",
        ha="center",
        va="center",
        fontsize=12.5,
        fontweight="bold",
        color="#202124",
    )

    states = {
        "None": (1.1, 3.2, 2.1, 1.15, "#F1F3F4", "#5F6368", "OfferStatus.None (0)\n[Початковий стан]\nПропозиція відсутня"),
        "Issued": (4.6, 3.2, 2.7, 1.35, "#FFF3E0", "#E65100", "OfferStatus.Issued (1)\n[Активний офер]\nchurnBps >= 5000\ntimestamp <= expiresAt"),
        "Claimed": (9.2, 4.5, 2.6, 1.1, "#E6F4EA", "#137333", "OfferStatus.Claimed (2)\n[Бонус нараховано]\nmint(customer, bonus)"),
        "Expired": (9.2, 2.8, 2.6, 1.1, "#FCE8E6", "#C5221F", "OfferStatus.Expired (3)\n[Термін дії минув]\ntimestamp > expiresAt"),
        "Cancelled": (9.2, 1.1, 2.6, 1.1, "#E8F0FE", "#1A73E8", "OfferStatus.Cancelled (4)\n[Скасовано власником]\nаварійне відкликання"),
    }

    for key, (x, y, w, h, fc, ec, text) in states.items():
        box = patches.FancyBboxPatch(
            (x, y),
            w,
            h,
            boxstyle="round,pad=0.03,rounding_size=0.18",
            facecolor=fc,
            edgecolor=ec,
            linewidth=2.0,
        )
        ax.add_patch(box)
        ax.text(x + w / 2, y + h / 2, text, ha="center", va="center", fontsize=8.8, fontweight="bold", color="#202124")

    ax.plot(0.45, 3.77, marker="o", markersize=12, color="#202124")
    ax.annotate("", xy=(1.08, 3.77), xytext=(0.55, 3.77), arrowprops=dict(arrowstyle="->", lw=2.0, color="#202124"))

    ax.annotate(
        "",
        xy=(4.58, 3.85),
        xytext=(3.22, 3.85),
        arrowprops=dict(arrowstyle="->", lw=2.0, color="#E65100"),
    )
    ax.text(3.9, 4.18, "issueOffer()\n[onlyOracle]", ha="center", fontsize=8.3, fontweight="bold", color="#BF360C")

    ax.annotate(
        "",
        xy=(9.18, 5.05),
        xytext=(7.32, 4.25),
        arrowprops=dict(arrowstyle="->", lw=2.0, color="#137333"),
    )
    ax.text(8.15, 4.92, "claimOffer()\n[t <= expiresAt]", ha="center", fontsize=8.2, fontweight="bold", color="#0D652D")

    ax.annotate(
        "",
        xy=(9.18, 3.45),
        xytext=(7.32, 3.70),
        arrowprops=dict(arrowstyle="->", lw=2.0, color="#C5221F"),
    )
    ax.text(8.25, 3.82, "expireOffer()\n[t > expiresAt]", ha="center", fontsize=8.2, fontweight="bold", color="#B31412")

    ax.annotate(
        "",
        xy=(9.18, 1.65),
        xytext=(7.32, 3.35),
        arrowprops=dict(arrowstyle="->", lw=2.0, color="#1A73E8"),
    )
    ax.text(
        7.55,
        1.78,
        "cancelOffer()\n[onlyOwner]",
        ha="center",
        fontsize=8.2,
        fontweight="bold",
        color="#174EA6",
        bbox=dict(boxstyle="round,pad=0.12", facecolor="white", edgecolor="#1A73E8"),
    )

    ax.plot([10.5, 10.5, 5.95, 5.95], [0.95, 0.45, 0.45, 3.15], ls="--", lw=1.6, color="#7B1FA2")
    ax.annotate("", xy=(5.95, 3.18), xytext=(5.95, 2.95), arrowprops=dict(arrowstyle="->", lw=1.6, color="#7B1FA2"))
    ax.text(
        8.2,
        0.58,
        "Повторний випуск нового офера issueOffer() дозволений лише з термінальних станів (2, 3, 4)",
        ha="center",
        fontsize=8.2,
        fontweight="bold",
        color="#4A148C",
        bbox=dict(boxstyle="round,pad=0.18", facecolor="white", edgecolor="#7B1FA2"),
    )

    out_path = FIG_DIR / "рис_2_2_оновлена_діаграма_станів.png"
    fig.tight_layout()
    fig.savefig(out_path, dpi=300)
    plt.close(fig)
    return out_path


def write_drawio_files() -> None:
    DIAG_DIR.mkdir(parents=True, exist_ok=True)
    state_xml = """<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="app.diagrams.net" modified="2026-12-03T15:00:00.000Z" agent="Antigravity" version="26.0.0" type="device">
  <diagram id="fsm_lr2" name="Offer FSM LR2">
    <mxGraphModel dx="1100" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1100" pageHeight="650" math="0" shadow="0">
      <root>
        <mxCell id="0"/>
        <mxCell id="1" parent="0"/>
        <mxCell id="s_none" value="&lt;b&gt;None (0)&lt;/b&gt;&#xa;Початковий стан" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#F1F3F4;strokeColor=#5F6368;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="80" y="240" width="170" height="80" as="geometry"/>
        </mxCell>
        <mxCell id="s_issued" value="&lt;b&gt;Issued (1)&lt;/b&gt;&#xa;churnScoreBps &amp;gt;= 5000&#xa;modelVersion + inputDataHash" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FFF3E0;strokeColor=#E65100;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="380" y="230" width="230" height="100" as="geometry"/>
        </mxCell>
        <mxCell id="s_claimed" value="&lt;b&gt;Claimed (2)&lt;/b&gt;&#xa;Бонус LPT нараховано" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#E6F4EA;strokeColor=#137333;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="780" y="90" width="200" height="80" as="geometry"/>
        </mxCell>
        <mxCell id="s_expired" value="&lt;b&gt;Expired (3)&lt;/b&gt;&#xa;Дедлайн минув" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#FCE8E6;strokeColor=#C5221F;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="780" y="240" width="200" height="80" as="geometry"/>
        </mxCell>
        <mxCell id="s_cancelled" value="&lt;b&gt;Cancelled (4)&lt;/b&gt;&#xa;Відкликано адміністратором" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#E8F0FE;strokeColor=#1A73E8;strokeWidth=2;" vertex="1" parent="1">
          <mxGeometry x="780" y="390" width="200" height="80" as="geometry"/>
        </mxCell>
        <mxCell id="e1" value="issueOffer() [onlyOracle]" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#E65100;strokeWidth=2;" edge="1" parent="1" source="s_none" target="s_issued">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e2" value="claimOffer() [t &amp;lt;= expiresAt]" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#137333;strokeWidth=2;" edge="1" parent="1" source="s_issued" target="s_claimed">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e3" value="expireOffer() [t &amp;gt; expiresAt]" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#C5221F;strokeWidth=2;" edge="1" parent="1" source="s_issued" target="s_expired">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="e4" value="cancelOffer() [onlyOwner]" style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#1A73E8;strokeWidth=2;" edge="1" parent="1" source="s_issued" target="s_cancelled">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
"""
    (DIAG_DIR / "рис_2_2_оновлена_діаграма_станів.drawio").write_text(state_xml, encoding="utf-8")


def main() -> None:
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    metrics = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    p1 = render_class_diagram_png()
    p2 = render_state_diagram_png()
    p3 = plot_gas_by_function(metrics)
    p4 = plot_before_after_optimization(metrics)
    write_drawio_files()
    for p in (p1, p2, p3, p4):
        print(f"Generated: {p}")


if __name__ == "__main__":
    main()
