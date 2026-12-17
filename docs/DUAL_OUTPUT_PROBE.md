# Dual Output proof of concept

The Windows Portable accepts `--dual-output-poc`. The normal Output menu controls **HYDRACTRL A**. The **Dual Output Test** menu starts or stops **HYDRACTRL B** and sets its resolution or rate independently. Outside this launch mode, the app uses the saved single-output sender name.

B renders a fixed green feedback sketch in a separate offscreen WebGL context. It uses the existing Spout bridge and stays independent of the operator’s control socket. A continues to run the operator’s sketch. The probe counts Hydra tick calls, offscreen paints and successful native sends separately. A paint without a successful send counts as a dropped paint.

## Windows acceptance

Resolume Arena 7.29.0 and the disposable HYDRACTRL Portable both used the NVIDIA GTX 960M. Arena listed both Spout sources at the same time. With both 720p senders publishing, switching the Arena Preview Monitor from A to B and back showed A’s rotating red quadrilateral and B’s rotating green triangle. The checkerboard stayed visible outside each shape, confirming that Arena decoded their transparent backgrounds. This check used individual source previews. The Untitled composition stayed empty.

Separate native receiver checks confirmed both names and streams, independent feedback, transparent corners, independent resizing to 960×540 on B, and continued reception on either sender when the other stopped. Interior alpha was 254/255 in both feedback sketches and corner alpha was 0/255.

## Preliminary throughput

The tests below ran on Intel HD Graphics 530 with Arena outside the benchmark. Rows use approximately five-second samples. GPU percentage is the busiest process GPU engine average. Shared GPU memory is the sum of per-process counters and can count shared allocations more than once.

| Requested A / B | Hydra ticks/s A / B | Paints/s A / B | Sends/s A / B | Dropped paints A / B | App CPU | App working set | GPU engine | Dedicated / shared GPU memory |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 720p60 / off | 60.0 / — | 60.0 / — | 60.0 / — | 0 / — | 22.2% | 1,182 MiB | 63.8% | 0 / 2,803 MiB |
| 720p30 / 720p30 | 29.7 / 30.1 | 29.7 / 29.7 | 29.7 / 29.7 | 0 / 0 | 15.3% | 1,418 MiB | 53.1% | 0 / 4,966 MiB |
| 720p60 / 720p30 | 60.2 / 30.1 | 60.2 / 30.1 | 60.2 / 30.1 | 0 / 0 | 28.8% | 1,448 MiB | unavailable | unavailable |
| 720p60 / 720p60 | 56.4 / 56.4 | 57.8 / 57.7 | 57.8 / 57.7 | 0 / 0 | 32.8% | 1,469 MiB | unavailable | unavailable |

The mixed-rate 720p60/30 case met its requested rates on this machine. Dual 60 fell below the requested rates before native sending. These short tests establish feasibility and leave sustained performance and simultaneous Arena layer compositing for later acceptance.

## Manual validation

1. On a dual-GPU machine, assign the disposable HYDRACTRL executable and Arena to the same GPU before launching them.
2. Launch the Portable with `--dual-output-poc`. Start A with the Output menu and start B with **Dual Output Test → Start B**.
3. Run an alpha test sketch on A, such as a colored quadrilateral masked over a fully transparent solid. B already renders a rotating green triangle. Find the two names in Arena’s Sources panel and preview each while both are publishing. Check for motion and checkerboard around each shape.
4. Change B’s resolution or rate and stop and restart each sender independently. The other sender should continue playing.

Phase IV requires a separate review and implementation. The probe provides no per-output scene library, focus, MIDI routing, or production configuration.
