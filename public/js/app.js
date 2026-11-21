document.querySelector('#current-year').textContent = new Date().getFullYear();

const main = document.querySelector('#main-content');

function renderHome() {
  main.innerHTML = `
    <section class="container py-5 my-lg-5">
      <div class="row align-items-center g-5 py-lg-5">
        <div class="col-lg-7">
          <p class="text-uppercase fw-bold text-success mb-3">Local plants, thoughtfully chosen</p>
          <h1 class="display-3 fw-bold mb-4">Grow a space that feels alive.</h1>
          <p class="lead text-secondary mb-4">Discover indoor and outdoor plants from trusted nurseries, then keep the plants you love organized in one calm place.</p>
          <div class="d-flex flex-wrap gap-3">
            <a class="btn btn-primary btn-lg" href="/shop">Find your next plant</a>
            <a class="btn btn-outline-dark btn-lg" href="/register?role=nursery_owner">Sell on Leafy</a>
          </div>
        </div>
        <div class="col-lg-5">
          <div class="p-5 bg-white rounded-5 shadow-sm" aria-label="Leafy marketplace highlights">
            <p class="display-5 mb-3" aria-hidden="true">🌿</p>
            <h2 class="h3">Plants with a local story</h2>
            <p class="mb-0 text-secondary">Compare light needs, space, price and availability before you buy. Every listing comes directly from an approved nursery.</p>
          </div>
        </div>
      </div>
    </section>
    <section class="py-5" style="background: var(--leafy-beige)">
      <div class="container py-4">
        <div class="row g-4">
          <div class="col-md-4"><h2 class="h4">Shop with confidence</h2><p>Clear stock, practical care guidance and transparent seller details.</p></div>
          <div class="col-md-4"><h2 class="h4">Support nurseries</h2><p>Discover independent growers and plant specialists serving your area.</p></div>
          <div class="col-md-4"><h2 class="h4">Remember what matters</h2><p>Keep optional notes and gentle reminders for plants in your own garden.</p></div>
        </div>
      </div>
    </section>`;
}

renderHome();
