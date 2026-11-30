import { connectDdsWorker } from 'bridge-dds-wasm/client';
import { type Seat, type Vul, handsFromPbn, parseContractCode } from 'bridge-play';
import { defineBridgePlay } from 'bridge-play/element';

const box = document.getElementById('tdc-play');
const button = box?.querySelector<HTMLButtonElement>('button');

if (box && button) {
  const deal = document.querySelector('.tdc-case h2#deal + pre, .tdc-case h2#deal + div > pre');
  if (deal) deal.after(box);
  box.hidden = false;

  const { pbn, dealer, vul, contract, worker } = box.dataset;
  let client: ReturnType<typeof connectDdsWorker> | null = null;

  button.addEventListener('click', () => {
    defineBridgePlay();
    client ??= connectDdsWorker(new Worker(worker!, { type: 'module' }));
    const player = document.createElement('bridge-play') as HTMLElement & Record<string, unknown>;
    player.setAttribute('lang', 'en');
    player.solver = client;
    player.deal = { hands: handsFromPbn(pbn!), dealer: dealer as Seat, vul: vul as Vul };
    const c = contract ? parseContractCode(contract) : null;
    if (c) player.play = { contract: c, played: [] };
    client
      .analyse(pbn!, { dealer, vulnerability: vul })
      .then((r) => (player.table = r.table))
      .catch(() => {});
    player.addEventListener('close', () => {
      player.remove();
      button.hidden = false;
      button.focus();
    });
    button.hidden = true;
    box.append(player);
  });
}
