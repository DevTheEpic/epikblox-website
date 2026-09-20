const query = document.getElementById('query');

function search() {
  let count = 0;

  document.querySelectorAll('[data-name]').forEach(card => {
    card.hidden = !card.dataset.name.toLowerCase().includes(
      query.value.trim().toLowerCase()
    );

    if (!card.hidden) count++;
  });

  document.getElementById('empty').hidden = count > 0;
}

query.addEventListener('input',search);

document.getElementById('search').addEventListener('submit',event => {
  event.preventDefault();
  search();
});
