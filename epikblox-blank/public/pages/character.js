import {materialChoices,canChooseMaterial,materialFor} from '/avatar-materials.js?v=1';
import {requireUser} from '/site.js';
import {palette,defaults,paintAvatar} from '/avatars.js';

const status = document.getElementById('status');

try {
  const user = await requireUser();

  if (user) {
    const colors = {...defaults};
    const materialEnabled = canChooseMaterial(user.username);
    let selectedMaterial = materialFor(user.username,user.data?.avatarMaterial);
    const allowed = new Set(Object.values(palette));

    for (const part of Object.keys(colors)) {
      if (allowed.has(user.data?.bodyColors?.[part])) {
        colors[part] = user.data.bodyColors[part];
      }
    }

    const avatar = document.getElementById('avatar');
    const saveStatus = document.getElementById('save-status');

    const names = {
      head:'Head',torso:'Torso',
      leftarm:'Left arm',rightarm:'Right arm',
      leftleg:'Left leg',rightleg:'Right leg',
      face:'Face'
    };

    for (const [part,name] of Object.entries(names)) {
      const label = document.createElement('label');
      label.className = 'color-row';
      label.textContent = name;

      const select = document.createElement('select');
      select.name = part;

      if (part == 'face') {
        select.add(new Option('Smile', 'Smile'));
        select.add(new Option('Frown', 'Frown'));

        select.value = colors.face || 'Smile';
      }
      else {
      for (const [name,value] of Object.entries(palette)) {
        select.add(new Option(name,value));
      }

      select.value = colors[part];
      select.style.borderLeftColor = colors[part];
      }

      select.addEventListener('change',() => {
        colors[part] = select.value;
        select.style.borderLeftColor = select.value;
        saveStatus.textContent = 'Unsaved changes';
        paintAvatar(avatar,colors,user.username,selectedMaterial);
      });

      label.append(select);
      document.getElementById('colors').append(label);
    }

    if (materialEnabled) {
      const label = document.createElement('label');
      label.className = 'color-row';
      label.textContent = 'Material';
      const select = document.createElement('select');
      select.id = 'avatar-material';
      select.style.borderLeftWidth = '1px';
      select.style.paddingInline = '5px';
      select.name = 'material';
      for (const {id,label} of materialChoices) select.add(new Option(label,id));
      select.value = selectedMaterial;
      select.addEventListener('change',() => {
        selectedMaterial = select.value;
        saveStatus.textContent = 'Unsaved changes';
        paintAvatar(avatar,colors,user.username,selectedMaterial);
      });
      label.append(select);
      document.getElementById('colors').append(label);
    }

    document.getElementById('character-content').hidden = false;
    status.hidden = true;
    paintAvatar(avatar,colors,user.username,selectedMaterial);

    document.getElementById('colors-form').addEventListener('submit',async event => {
      event.preventDefault();

      const fields = document.getElementById('color-fields');
      if (fields.disabled) return;

      fields.disabled = true;
      saveStatus.textContent = 'Saving...';

      try {
        const response = await fetch('/api/avatar',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({colors,...(materialEnabled ? {material:selectedMaterial} : {})}),
          signal:AbortSignal.timeout(15000)
        });

        if (response.status === 401) {
          location.replace('/login');
          return;
        }

        const result = await response.json();

        if (!response.ok || result.saved !== true) {
          throw new Error(result.error || 'Could not save. Please try again.');
        }

        saveStatus.textContent = 'Saved!';
      } catch (error) {
        saveStatus.textContent = error.message;
      } finally {
        fields.disabled = false;
      }
    });
  }
} catch (error) {
  status.textContent = error.message;
}

