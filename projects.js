// Each open project is its own document. Closing it unloads all mesh buffers,
// event handlers and in-flight requests, even when the project is still loading.
const $ = id => document.getElementById(id);
const home = new URL(location.href);
home.searchParams.delete('project');
home.searchParams.delete('appearance');
home.hash = '';

function openLibrary(projects) {
  document.title = 'Projects · Furniture workspace';
  for (const project of projects) {
    const card = $('project-card').content.firstElementChild.cloneNode(true);
    const target = new URL(home);
    target.searchParams.set('project', project.id);
    target.hash = 'tab=' + project.scenes[0].id;
    card.href = target;
    card.setAttribute('aria-label', 'Open project ' + project.name);
    card.querySelector('img').src = project.path + project.cover + '?v=' + project.revision;
    card.querySelector('h2').textContent = project.name;
    const summary = card.querySelector('p');
    if (project.description) summary.textContent = project.description;
    else summary.remove();
    const stats = [[project.scenes.length, 'scene'], [project.pieces, 'piece'], [project.sheets, 'sheet']];
    if (project.planks) stats.push([project.planks, 'plank']);
    for (const [n, label] of stats) {
      const stat = document.createElement('span');
      stat.textContent = n + ' ' + label + (n === 1 ? '' : 's');
      card.querySelector('.project-stats').append(stat);
    }
    $('project-list').append(card);
  }
  $('library').hidden = false;
  // Pasting a pre-project link while the picker is open can change only the
  // fragment. Navigate to the project document in that case as well.
  window.addEventListener('hashchange', () => {
    const url = new URL(location.href);
    if (!url.searchParams.has('project') && new URLSearchParams(url.hash.slice(1)).has('tab')) {
      url.searchParams.set('project', 'long-table');
      location.replace(url);
    }
  });
}

async function openProject(project) {
  document.title = project.name + ' · Furniture workspace';
  $('project-name').textContent = project.name;
  $('units').hidden = true;
  $('close-project').href = home;
  $('close-project').hidden = false;
  $('status').textContent = 'Opening ' + project.name + '…';
  for (const scene of project.scenes) {
    const tab = document.createElement('button');
    tab.dataset.tab = scene.id;
    tab.textContent = scene.name;
    $('scene-tabs').append(tab);
  }
  $('workspace').hidden = false;
  $('build-info').hidden = false;
  document.querySelector('nav').hidden = false;
  // Only load Three.js and the selected model after a project is opened.
  const {startViewer} = await import('./app.js?v=manufacturing-193');
  await startViewer(project);
}

try {
  const res = await fetch('projects.json', {cache:'no-cache'});
  if (!res.ok) throw Error('Cannot load project list');
  const projects = await res.json();
  const id = new URLSearchParams(location.search).get('project');
  // Pre-project bookmarks and published audit links already use #tab=…
  const legacy = !id && new URLSearchParams(location.hash.slice(1)).has('tab');
  const project = projects.find(p => p.id === (legacy ? 'long-table' : id));
  if (project) {
    if (legacy) {
      const url = new URL(location.href);
      url.searchParams.set('project', project.id);
      history.replaceState(history.state, '', url);
    }
    await openProject(project);
  } else {
    openLibrary(projects);
    if (id) throw Error('Project unavailable. Choose one of the projects below.');
    $('status').hidden = true;
  }
} catch (error) {
  console.error(error);
  $('status').textContent = error.message;
  $('status').classList.add('error');
}
