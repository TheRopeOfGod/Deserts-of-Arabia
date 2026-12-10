import pickle, math, sys, os
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
ids = sys.argv[1:]
fig, axs = plt.subplots(len(ids), 1, figsize=(16, 2.6 * len(ids)))
for ax, cid in zip(axs if len(ids) > 1 else [axs], ids):
    d = pickle.load(open(f'cache/{cid}.pkl', 'rb'))
    tr, P = d['track'], d['rootPos']
    t = [i / 30 for i in range(len(P))]
    g = min(min(x['toe3-1.L'][2], x['toe3-1.R'][2]) for x in tr)
    ax.plot(t, [p[2] - g for p in P], label='hips', c='k')
    ax.plot(t, [x['foot.L'][2] - g for x in tr], label='footL', c='tab:blue', lw=0.8)
    ax.plot(t, [x['foot.R'][2] - g for x in tr], label='footR', c='tab:red', lw=0.8)
    ax.plot(t, [x['wrist.L'][2] - g for x in tr], label='handL', c='tab:green', lw=0.8, ls='--')
    ax.plot(t, [x['wrist.R'][2] - g for x in tr], label='handR', c='tab:olive', lw=0.8, ls='--')
    sp = [0] + [math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]) * 30 for i in range(1, len(P))]
    ax.plot(t, [min(s, 6) / 3 for s in sp], label='speed/3', c='tab:purple', lw=0.8)
    ax.set_title(cid, loc='left', fontsize=9); ax.grid(alpha=0.3); ax.set_xlim(0, t[-1])
    ax.set_xticks([i for i in range(0, int(t[-1]) + 1, 1 if t[-1] < 30 else 5)])
axs[0].legend(ncol=7, fontsize=7) if len(ids) > 1 else None
plt.tight_layout(); plt.savefig(sys.argv[0].replace('overview.py', '') + 'overview.png', dpi=70)
