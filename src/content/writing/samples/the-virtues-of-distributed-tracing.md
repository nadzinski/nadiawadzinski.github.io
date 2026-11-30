---
title: "The virtues of distributed tracing"
date: 2026-08-21
topics: [Observability]
description: "Lorem ipsum dolor sit amet, consectetur adipiscing elit."
draft: true
---

Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.

## Distributed tracing

Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.

Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium doloremque laudantium, totam rem aperiam, eaque ipsa quae ab illo inventore veritatis et quasi architecto beatae vitae dicta sunt explicabo.

<figure>
<svg viewBox="0 0 640 250" role="img" aria-label="Trace waterfall: one request fanning out into spans across services">
  <g font-family="Red Hat Mono, ui-monospace, monospace" font-size="11" fill="#4b4b46">
    <line x1="170" y1="30" x2="620" y2="30" stroke="#dcdad3"/>
    <g stroke="#eae9e3">
      <line x1="170" y1="34" x2="170" y2="232"/><line x1="282.5" y1="34" x2="282.5" y2="232"/>
      <line x1="395" y1="34" x2="395" y2="232"/><line x1="507.5" y1="34" x2="507.5" y2="232"/>
      <line x1="620" y1="34" x2="620" y2="232"/>
    </g>
    <text x="170" y="22" fill="#76766f">0 ms</text>
    <text x="282.5" y="22" fill="#76766f" text-anchor="middle">60</text>
    <text x="395" y="22" fill="#76766f" text-anchor="middle">120</text>
    <text x="507.5" y="22" fill="#76766f" text-anchor="middle">180</text>
    <text x="620" y="22" fill="#76766f" text-anchor="end">240</text>
    <text x="16" y="58">GET /search</text>
    <rect x="170" y="47" width="450" height="16" fill="#353b9e"/>
    <text x="28" y="88">django.view</text>
    <rect x="182" y="77" width="420" height="16" fill="#6f74c4"/>
    <text x="40" y="118">postgres.query</text>
    <rect x="196" y="107" width="64" height="16" fill="#b8bae0"/>
    <text x="40" y="148">elasticsearch</text>
    <rect x="268" y="137" width="232" height="16" fill="#353b9e"/>
    <text x="508" y="149" fill="#1c1c1a">124 ms</text>
    <text x="40" y="178">postgres.query</text>
    <rect x="508" y="167" width="44" height="16" fill="#b8bae0"/>
    <text x="40" y="208">render</text>
    <rect x="556" y="197" width="42" height="16" fill="#b8bae0"/>
    <g stroke="#cbcac2" fill="none">
      <path d="M20 64 V82 H26"/><path d="M32 94 V202 H38"/>
      <path d="M32 112 H38"/><path d="M32 142 H38"/><path d="M32 172 H38"/>
    </g>
  </g>
</svg>
<figcaption>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Integer posuere erat a ante.</figcaption>
</figure>

Nemo enim ipsam voluptatem quia voluptas sit aspernatur aut odit aut fugit, sed quia consequuntur magni dolores eos qui ratione voluptatem sequi nesciunt.

## OpenTelemetry

Neque porro quisquam est, qui dolorem ipsum quia dolor sit amet, consectetur, adipisci velit. Quis autem vel eum iure reprehenderit qui in ea voluptate velit esse `start_as_current_span` quam nihil molestiae consequatur.

```python title="tracing.py" caption="Lorem ipsum dolor sit amet"
from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import (
    OTLPSpanExporter,
)

resource = Resource.create({"service.name": "search-api"})
provider = TracerProvider(resource=resource)
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
trace.set_tracer_provider(provider)

tracer = trace.get_tracer(__name__)


def search(request):
    with tracer.start_as_current_span("search") as span:
        span.set_attribute("user.id", request.user.id)
        span.set_attribute("search.query_length", len(request.q))
        # child spans: postgres, elasticsearch
        results = run_query(request.q)
        span.set_attribute("search.result_count", len(results))
        return render(results)
```

Ut enim ad minima veniam, quis nostrum exercitationem ullam corporis suscipit laboriosam, nisi ut aliquid ex ea commodi consequatur.

## Structured wide event data

At vero eos et accusamus et iusto odio dignissimos ducimus qui blanditiis praesentium voluptatum deleniti atque corrupti quos dolores et quas molestias excepturi sint occaecati cupiditate non provident.

> I like looking at how complex systems fail and thinking about what we can do to make them more resilient.

Similique sunt in culpa qui officia deserunt mollitia animi, id est laborum et dolorum fuga. Et harum quidem rerum facilis est et expedita distinctio.

## How complex systems fail

Temporibus autem quibusdam et aut officiis debitis aut rerum necessitatibus saepe eveniet ut et voluptates repudiandae sint et molestiae non recusandae. Itaque earum rerum hic tenetur a sapiente delectus.
